import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronLeft,
  Download,
  ExternalLink,
  FileText,
  Files,
  Loader2,
  X,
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
  BatchEnteredValues,
  BatchMissingFieldItem,
  BatchTemplateCandidate,
  CanonicalTemplateKey,
  checkBatchSignatureStatus,
  generateBatchPreviewPdfs,
  GeneratedBatchDocument,
  getMissingLogicalFieldsForTemplate,
  IMMIGRATION_WARRANT_MATTERS,
  loadAllCanonicalMappings,
  resolveTaskBatchCandidates,
  saveBatchEnteredValuesToTaskAndCustomer,
} from '../services/batchDocumentService';
import { PdfSignatureOptionBanner } from './PdfSignatureOptionBanner';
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
}: BatchDocumentModalProps) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [workingTask, setWorkingTask] = useState<Task>(task);
  const [isLoadingMappings, setIsLoadingMappings] = useState(false);
  const [mappingError, setMappingError] = useState<string | null>(null);
  const [mappingsByKey, setMappingsByKey] = useState<
    Partial<Record<CanonicalTemplateKey, ResolvedPdfMapping>>
  >({});

  const [selectedKeys, setSelectedKeys] = useState<CanonicalTemplateKey[]>([]);
  const [enteredValues, setEnteredValues] = useState<BatchEnteredValues>({});
  const [cameFromMissingStep, setCameFromMissingStep] = useState(false);

  const [useSignature, setUseSignature] = useState(true);
  const [sigStatus, setSigStatus] = useState<{
    hasAnySignatureField: boolean;
    activeSignature: CustomerActiveSignature | null;
  }>({ hasAnySignatureField: false, activeSignature: null });

  const [isSavingAndGenerating, setIsSavingAndGenerating] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [generatedDocs, setGeneratedDocs] = useState<GeneratedBatchDocument[]>([]);
  const [activeDocKey, setActiveDocKey] = useState<CanonicalTemplateKey | null>(null);
  const [pageCounts, setPageCounts] = useState<Record<string, number>>({});

  const generatedDocsRef = useRef<GeneratedBatchDocument[]>([]);
  generatedDocsRef.current = generatedDocs;

  const revokeDocs = (docs: GeneratedBatchDocument[]) => {
    for (const d of docs) {
      if (d.url) {
        try {
          URL.revokeObjectURL(d.url);
        } catch {
          // ignore
        }
      }
    }
  };

  useEffect(() => {
    return () => {
      revokeDocs(generatedDocsRef.current);
    };
  }, []);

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
    });
  }, [workingTask, templates, taskChecklists, visaTypes]);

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

    setStep(1);
    setWorkingTask(task);
    setEnteredValues({});
    setCameFromMissingStep(false);
    setActionError(null);
    setMappingError(null);
    setUseSignature(true);
    setPageCounts({});
    revokeDocs(generatedDocsRef.current);
    setGeneratedDocs([]);
    setActiveDocKey(null);

    const initialCandidates = resolveTaskBatchCandidates({
      task,
      templates,
      taskChecklists,
      visaTypes,
    });
    const defaultKeys = initialCandidates
      .filter((c) => c.defaultSelected && c.templateKey)
      .map((c) => c.templateKey as CanonicalTemplateKey);
    setSelectedKeys(defaultKeys);

    let cancelled = false;
    setIsLoadingMappings(true);
    loadAllCanonicalMappings()
      .then((loaded) => {
        if (!cancelled) {
          setMappingsByKey(loaded);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setMappingError(err?.message || '서식 좌표 매핑을 불러오지 못했습니다.');
        }
      })
      .finally(() => {
        if (!cancelled) setIsLoadingMappings(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, task?.id]);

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

  // Missing field counts per canonical template for Step 1 badges
  const missingCountByTemplate = useMemo(() => {
    const counts: Partial<Record<CanonicalTemplateKey, number>> = {};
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
      task: workingTask,
      customer: linkedCustomer,
      users,
      profile,
    });
  }, [selectedKeys, mappingsByKey, workingTask, linkedCustomer, users, profile]);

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

  const toggleSelectKey = (key: CanonicalTemplateKey) => {
    setSelectedKeys((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const runGenerate = async (params: {
    taskForGen: Task;
    overridesForGen: BatchEnteredValues;
    signatureFlag: boolean;
  }) => {
    const { taskForGen, overridesForGen, signatureFlag } = params;
    setIsSavingAndGenerating(true);
    setActionError(null);
    try {
      const docs = await generateBatchPreviewPdfs({
        templateKeys: selectedKeys,
        mappingsByKey,
        task: taskForGen,
        customer: linkedCustomer,
        customers,
        users,
        profile,
        overrides: overridesForGen,
        useSignature: signatureFlag,
      });

      revokeDocs(generatedDocsRef.current);
      setGeneratedDocs(docs);
      setPageCounts({});
      const firstValid = docs.find((d) => d.blob) || docs[0] || null;
      setActiveDocKey(firstValid ? firstValid.templateKey : null);
      setStep(3);
    } catch (err: any) {
      setActionError(err?.message || '서류 작성 중 오류가 발생했습니다.');
    } finally {
      setIsSavingAndGenerating(false);
    }
  };

  const handleStartFromStep1 = async () => {
    if (selectedKeys.length === 0) return;
    setActionError(null);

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
    });
  };

  const handleCloseModal = () => {
    if (isSavingAndGenerating) return;
    revokeDocs(generatedDocsRef.current);
    setGeneratedDocs([]);
    onClose();
  };

  const activeDoc = useMemo(
    () => generatedDocs.find((d) => d.templateKey === activeDocKey) || generatedDocs[0] || null,
    [generatedDocs, activeDocKey]
  );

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
              서식 없음(작성용 PDF 없음)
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

  const renderFieldInput = (item: BatchMissingFieldItem) => {
    const { def } = item;
    const val = enteredValues[def.key] ?? '';

    const setField = (next: any) => {
      setEnteredValues((prev) => ({ ...prev, [def.key]: next }));
    };

    const baseInputClass =
      'w-full px-3.5 py-2.5 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none transition-all dark:text-white text-sm';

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
        <div className="flex bg-neutral-100 dark:bg-neutral-800 p-1 rounded-xl h-[42px]">
          <button
            type="button"
            onClick={() => setField('male')}
            className={cn(
              'flex-1 text-sm font-semibold rounded-lg transition-colors cursor-pointer',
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
              'flex-1 text-sm font-semibold rounded-lg transition-colors cursor-pointer',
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
            <p className="text-xs text-neutral-500 dark:text-neutral-400 pl-1">
              ₩{Number(numeric).toLocaleString('ko-KR')}
            </p>
          )}
        </div>
      );
    }

    if (def.inputType === 'immigrationMatters') {
      const selectedList: string[] = Array.isArray(val) ? val : [];
      return (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {IMMIGRATION_WARRANT_MATTERS.map((matter) => {
            const checked = selectedList.includes(matter);
            return (
              <label
                key={matter}
                className={cn(
                  'flex items-center gap-2 px-3 py-2 rounded-xl border text-xs cursor-pointer transition-colors',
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
                  className="w-4 h-4 rounded border-neutral-300 text-blue-600 focus:ring-blue-500 cursor-pointer shrink-0"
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
      const otherDetail = enteredValues.agencyOtherTaskDetail || '';
      return (
        <div className="space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {AGENCY_CONFIRMATION_TASKS.map((taskLabel) => {
              const checked = selectedList.includes(taskLabel);
              return (
                <label
                  key={taskLabel}
                  className={cn(
                    'flex items-center gap-2 px-3 py-2 rounded-xl border text-xs cursor-pointer transition-colors',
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
                    className="w-4 h-4 rounded border-neutral-300 text-blue-600 focus:ring-blue-500 cursor-pointer shrink-0"
                  />
                  <span className="truncate">{taskLabel}</span>
                </label>
              );
            })}
          </div>
          {selectedList.includes('기타신고') && (
            <input
              type="text"
              value={otherDetail}
              onChange={(e) =>
                setEnteredValues((prev) => ({
                  ...prev,
                  agencyOtherTaskDetail: e.target.value,
                }))
              }
              placeholder="기타신고 내용 입력"
              className={baseInputClass}
            />
          )}
        </div>
      );
    }

    if (def.inputType === 'generalDelegatedMatter') {
      return (
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
          <div className="sm:col-span-6">
            <input
              type="text"
              value={val}
              onChange={(e) => setField(e.target.value)}
              placeholder="민원명 (예: 출입국사실증명)"
              className={baseInputClass}
            />
          </div>
          <div className="sm:col-span-2">
            <input
              type="number"
              min="1"
              value={enteredValues.generalDelegatedMatterQuantity ?? '1'}
              onChange={(e) =>
                setEnteredValues((prev) => ({
                  ...prev,
                  generalDelegatedMatterQuantity: e.target.value,
                }))
              }
              placeholder="통수"
              className={baseInputClass}
            />
          </div>
          <div className="sm:col-span-4">
            <input
              type="text"
              value={enteredValues.generalDelegatedMatterUsage ?? ''}
              onChange={(e) =>
                setEnteredValues((prev) => ({
                  ...prev,
                  generalDelegatedMatterUsage: e.target.value,
                }))
              }
              placeholder="용도 (선택)"
              className={baseInputClass}
            />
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

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
        <motion.div
          initial={{ scale: 0.95, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          exit={{ scale: 0.95, opacity: 0 }}
          className={cn(
            'bg-white dark:bg-neutral-900 flex flex-col shadow-2xl overflow-hidden border border-neutral-200 dark:border-neutral-800 rounded-3xl w-full max-h-[90vh]',
            step === 3 ? 'max-w-5xl h-[90vh]' : 'max-w-3xl'
          )}
        >
          {/* Header */}
          <div className="shrink-0 px-6 py-4 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                <Files size={18} />
              </div>
              <div className="min-w-0">
                <h3 className="text-lg font-bold text-neutral-900 dark:text-white truncate">
                  {step === 1
                    ? '서류 작성'
                    : step === 2
                      ? '빠진 정보 입력'
                      : '작성된 서류 미리보기'}
                </h3>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                  {step === 1
                    ? '이 업무의 요건·제출서류에 연결된 서식을 선택해 한 번에 작성합니다.'
                    : step === 2
                      ? '입력한 값은 업무에 저장되고 고객 정보에도 반영됩니다. 비워 두고 넘어갈 수도 있습니다.'
                      : `총 ${generatedDocs.length}개 서류 · 미리보기 전용 (드라이브에 자동 저장되지 않습니다)`}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleCloseModal}
              disabled={isSavingAndGenerating}
              title="닫기"
              aria-label="닫기"
              className="w-10 h-10 flex items-center justify-center hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full text-neutral-500 dark:text-neutral-400 transition-colors shrink-0 cursor-pointer disabled:opacity-40"
            >
              <X size={20} />
            </button>
          </div>

          {/* Body */}
          <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
            {actionError && (
              <div className="mx-6 mt-4 p-3.5 rounded-xl bg-red-50 dark:bg-red-950/20 border border-red-200 dark:border-red-900/40 text-red-700 dark:text-red-300 text-xs flex items-start gap-2 shrink-0">
                <AlertCircle size={16} className="shrink-0 mt-0.5" />
                <span>{actionError}</span>
              </div>
            )}

            {mappingError && (
              <div className="mx-6 mt-4 p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/40 text-amber-700 dark:text-amber-300 text-xs flex items-start gap-2 shrink-0">
                <AlertCircle size={16} className="shrink-0 mt-0.5" />
                <span>{mappingError}</span>
              </div>
            )}

            {/* STEP 1: Document Picker */}
            {step === 1 && (
              <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
                {/* Linked templates */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                      이 업무에 연결된 서식 ({linkedCandidates.length})
                    </h4>
                  </div>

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

                {/* Remaining canonical templates */}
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

                {/* Signature option */}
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
                            {renderFieldInput(item)}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* STEP 3: Preview */}
            {step === 3 && (
              <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
                {/* Document List Sidebar */}
                <div className="md:w-64 shrink-0 border-b md:border-b-0 md:border-r border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-3 overflow-x-auto md:overflow-y-auto">
                  <p className="hidden md:block text-xs font-bold text-neutral-400 dark:text-neutral-500 px-2 mb-2">
                    작성된 서류 ({generatedDocs.length})
                  </p>
                  <div className="flex md:flex-col gap-1.5">
                    {generatedDocs.map((docItem) => {
                      const isActive = activeDoc?.templateKey === docItem.templateKey;
                      const pagesCount = pageCounts[docItem.templateKey];
                      return (
                        <button
                          key={docItem.templateKey}
                          type="button"
                          onClick={() => setActiveDocKey(docItem.templateKey)}
                          className={cn(
                            'flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-left transition-colors shrink-0 md:shrink md:w-full cursor-pointer border',
                            isActive
                              ? 'bg-blue-50 dark:bg-blue-900/30 border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300'
                              : 'bg-white dark:bg-neutral-900 border-transparent hover:bg-neutral-50 dark:hover:bg-neutral-800 text-neutral-700 dark:text-neutral-300'
                          )}
                        >
                          {docItem.error ? (
                            <AlertCircle size={16} className="text-red-500 shrink-0" />
                          ) : (
                            <FileText
                              size={16}
                              className={cn(
                                'shrink-0',
                                isActive
                                  ? 'text-blue-600 dark:text-blue-400'
                                  : 'text-neutral-400'
                              )}
                            />
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-bold truncate">
                              {docItem.displayName}
                            </p>
                            <p className="text-[11px] text-neutral-400 truncate">
                              {docItem.error
                                ? '생성 실패'
                                : pagesCount
                                  ? `${pagesCount}페이지`
                                  : '미리보기 준비됨'}
                            </p>
                          </div>
                          {!docItem.error && isActive && (
                            <Check size={14} className="text-blue-600 dark:text-blue-400 shrink-0 hidden md:block" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Active Document Preview Pane */}
                <div className="flex-1 min-h-0 flex flex-col bg-neutral-100 dark:bg-neutral-950 overflow-hidden">
                  {activeDoc && (
                    <div className="shrink-0 px-4 py-3 bg-white dark:bg-neutral-900 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-3 flex-wrap">
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-neutral-900 dark:text-white truncate">
                          {activeDoc.displayName}
                        </p>
                        {!activeDoc.error && (
                          <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate">
                            {activeDoc.fileName}
                          </p>
                        )}
                      </div>
                      {!activeDoc.error && activeDoc.url && (
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              openDocumentPreview({
                                blob: activeDoc.blob || undefined,
                                url: activeDoc.url!,
                                name: activeDoc.fileName,
                                mimeType: 'application/pdf',
                              })
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition-colors cursor-pointer"
                          >
                            <ExternalLink size={14} />
                            열기
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const a = document.createElement('a');
                              a.href = activeDoc.url!;
                              a.download = activeDoc.fileName;
                              document.body.appendChild(a);
                              a.click();
                              document.body.removeChild(a);
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-200 text-xs font-bold transition-colors cursor-pointer"
                          >
                            <Download size={14} />
                            다운로드
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="flex-1 overflow-auto p-4 sm:p-6 flex flex-col items-center">
                    {sigStatus.hasAnySignatureField && (
                      <div className="w-full max-w-[640px] mb-4 shrink-0">
                        <PdfSignatureOptionBanner
                          hasSignatureField={sigStatus.hasAnySignatureField}
                          activeSignature={sigStatus.activeSignature}
                          useSignature={useSignature}
                          onToggleUseSignature={handleToggleSignatureInPreview}
                        />
                      </div>
                    )}

                    {isSavingAndGenerating ? (
                      <div className="flex flex-col items-center justify-center py-16 text-neutral-500 dark:text-neutral-400 gap-2">
                        <Loader2 size={24} className="animate-spin text-blue-600" />
                        <p className="text-sm font-medium">PDF를 생성하는 중입니다...</p>
                      </div>
                    ) : activeDoc?.error ? (
                      <div className="w-full max-w-md my-10 p-5 rounded-2xl bg-white dark:bg-neutral-900 border border-red-200 dark:border-red-900/40 text-center space-y-2">
                        <AlertCircle size={28} className="text-red-500 mx-auto" />
                        <p className="text-sm font-bold text-neutral-900 dark:text-white">
                          서류를 생성하지 못했습니다
                        </p>
                        <p className="text-xs text-red-600 dark:text-red-400">
                          {activeDoc.error}
                        </p>
                      </div>
                    ) : activeDoc?.blob ? (
                      <Document
                        key={activeDoc.url || activeDoc.templateKey}
                        file={activeDoc.blob}
                        onLoadSuccess={({ numPages }) => {
                          setPageCounts((prev) => ({
                            ...prev,
                            [activeDoc.templateKey]: numPages,
                          }));
                        }}
                        loading={
                          <div className="flex items-center gap-2 text-sm text-neutral-500 my-12">
                            <Loader2 size={18} className="animate-spin" />
                            PDF 미리보기 불러오는 중...
                          </div>
                        }
                        error={
                          <div className="text-sm text-red-500 my-12">
                            PDF 미리보기를 표시하지 못했습니다. 위 "열기" 또는 "다운로드"를 이용해 주세요.
                          </div>
                        }
                      >
                        {Array.from(
                          { length: pageCounts[activeDoc.templateKey] || 1 },
                          (_, idx) => (
                            <Page
                              key={`${activeDoc.templateKey}_page_${idx + 1}`}
                              pageNumber={idx + 1}
                              renderTextLayer={false}
                              renderAnnotationLayer={false}
                              className="shadow-lg mb-4 bg-white"
                              width={Math.min(
                                620,
                                typeof window !== 'undefined' ? window.innerWidth - 80 : 600
                              )}
                            />
                          )
                        )}
                      </Document>
                    ) : (
                      <div className="text-sm text-neutral-500 my-12">
                        표시할 서류가 없습니다.
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="shrink-0 px-6 py-4 border-t border-neutral-100 dark:border-neutral-800 bg-white dark:bg-neutral-900 flex items-center justify-between gap-3 flex-wrap">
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
                    selectedKeys.length === 0 ||
                    isLoadingMappings ||
                    isSavingAndGenerating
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
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setActionError(null);
                      setStep(1);
                    }}
                    disabled={isSavingAndGenerating}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-300 text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <ChevronLeft size={16} />
                    서류 다시 고르기
                  </button>
                  {cameFromMissingStep && aggregatedMissingFields.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setActionError(null);
                        setStep(2);
                      }}
                      disabled={isSavingAndGenerating}
                      className="px-4 py-2.5 rounded-xl bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-300 text-sm font-semibold transition-colors cursor-pointer disabled:opacity-50"
                    >
                      빠진 정보 입력
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={handleCloseModal}
                  disabled={isSavingAndGenerating}
                  className="px-5 py-2.5 rounded-xl bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-300 text-sm font-bold transition-colors cursor-pointer"
                >
                  닫기
                </button>
              </>
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
