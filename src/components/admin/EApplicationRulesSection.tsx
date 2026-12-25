import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CheckCircle2,
  Download,
  Edit2,
  FileSpreadsheet,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import * as XLSX from 'xlsx';
import {
  EApplicationDayOfWeekPolicy,
  EApplicationMethod,
  EApplicationRule,
  EApplicationRuleResult,
  UserProfile,
  VisaTaskContent,
  VisaType,
} from '../../types';
import {
  BatchUpsertEApplicationRuleItem,
  batchUpsertEApplicationRules,
  createEApplicationRule,
  deleteEApplicationRule,
  EApplicationRuleInput,
  fetchEApplicationRules,
  subscribeEApplicationRulesCache,
  updateEApplicationRule,
} from '../../services/eApplicationRulesService';
import {
  addEApplicationHoliday,
  EApplicationHolidaysState,
  fetchEApplicationHolidays,
  removeEApplicationHoliday,
  subscribeEApplicationHolidaysCache,
} from '../../services/eApplicationHolidaysService';
import {
  buildEApplicationRuleSignature,
  extractVisaCode,
  formatDayOfWeekPolicyLabel,
  formatEApplicationMethodLabel,
  formatEApplicationResultLabel,
  normalizeTaskContentKey,
  normalizeVisaCodeList,
  parseDayOfWeekPolicyLabel,
  parseEApplicationMethodLabel,
  parseEApplicationResultLabel,
  parseVisaCodesCell,
  serializeVisaCodes,
} from '../../utils/eApplicationRuleUtils';
import {
  DEFAULT_2027_E_APPLICATION_HOLIDAYS,
  formatHolidayDateWithWeekday,
} from '../../utils/eApplicationScheduleUtils';
import ConfirmModal from '../ConfirmModal';
import { cn } from '../../lib/utils';

interface EApplicationRulesSectionProps {
  profile: UserProfile;
  visaTaskContents: VisaTaskContent[];
  visaTypes: VisaType[];
  onToast: (toast: { message: string; type: 'success' | 'error' | 'info' }) => void;
}

interface ParsedRuleImportRow {
  rowNumber: number;
  status: 'create' | 'update' | 'error';
  reason: string;
  targetId?: string;
  input?: EApplicationRuleInput;
  rawTaskContent: string;
  rawCurrentVisas: string;
  rawTargetVisas: string;
  rawResult: string;
  rawApplicationMethod: string;
  rawDayOfWeekPolicy: string;
}

function getCellValue(row: Record<string, any>, aliases: string[]): string {
  const keys = Object.keys(row);
  for (const alias of aliases) {
    const target = alias.replace(/\s+/g, '').toLowerCase();
    const matchedKey = keys.find(
      (k) => k.replace(/\s+/g, '').toLowerCase() === target
    );
    if (
      matchedKey !== undefined &&
      row[matchedKey] !== undefined &&
      row[matchedKey] !== null
    ) {
      return String(row[matchedKey]).trim();
    }
  }
  return '';
}

export default function EApplicationRulesSection({
  profile,
  visaTaskContents,
  visaTypes,
  onToast,
}: EApplicationRulesSectionProps) {
  const [rules, setRules] = useState<EApplicationRule[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [searchTerm, setSearchTerm] = useState<string>('');

  // Holidays state
  const [holidaysState, setHolidaysState] = useState<EApplicationHolidaysState>({
    byYear: { '2027': [...DEFAULT_2027_E_APPLICATION_HOLIDAYS] },
    labels: {},
  });
  const [selectedHolidayYear, setSelectedHolidayYear] = useState<string>('2027');
  const [newHolidayDate, setNewHolidayDate] = useState<string>('');
  const [newHolidayLabel, setNewHolidayLabel] = useState<string>('');
  const [isHolidayMutating, setIsHolidayMutating] = useState<boolean>(false);

  // Create / Edit Modal
  const [isFormOpen, setIsFormOpen] = useState<boolean>(false);
  const [editingRule, setEditingRule] = useState<EApplicationRule | null>(null);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [formTaskContent, setFormTaskContent] = useState<string>('');
  const [formCurrentVisas, setFormCurrentVisas] = useState<string[]>([]);
  const [formCurrentVisaInput, setFormCurrentVisaInput] = useState<string>('');
  const [formTargetVisas, setFormTargetVisas] = useState<string[]>([]);
  const [formTargetVisaInput, setFormTargetVisaInput] = useState<string>('');
  const [formResult, setFormResult] = useState<EApplicationRuleResult>('possible');
  const [formApplicationMethod, setFormApplicationMethod] =
    useState<EApplicationMethod>('');
  const [formDayOfWeekPolicy, setFormDayOfWeekPolicy] =
    useState<EApplicationDayOfWeekPolicy>('');

  // Delete Confirm
  const [deleteTarget, setDeleteTarget] = useState<EApplicationRule | null>(null);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);

  // Excel Import Modal
  const [isImportModalOpen, setIsImportModalOpen] = useState<boolean>(false);
  const [importFileName, setImportFileName] = useState<string>('');
  const [importRows, setImportRows] = useState<ParsedRuleImportRow[]>([]);
  const [isImporting, setIsImporting] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let mounted = true;
    const unsubscribeRules = subscribeEApplicationRulesCache((list) => {
      if (mounted) setRules(list);
    });
    const unsubscribeHolidays = subscribeEApplicationHolidaysCache((state) => {
      if (mounted) setHolidaysState(state);
    });

    fetchEApplicationRules()
      .then((list) => {
        if (mounted) setRules(list);
      })
      .catch(() => {
        if (mounted) {
          onToast({
            message: '전자민원 조건표를 불러오는 중 오류가 발생했습니다.',
            type: 'error',
          });
        }
      })
      .finally(() => {
        if (mounted) setIsLoading(false);
      });

    fetchEApplicationHolidays()
      .then((state) => {
        if (mounted) setHolidaysState(state);
      })
      .catch(() => {});

    return () => {
      mounted = false;
      unsubscribeRules();
      unsubscribeHolidays();
    };
  }, [onToast]);

  const holidayYears = useMemo(() => {
    const years = Object.keys(holidaysState.byYear);
    if (!years.includes('2027')) years.push('2027');
    return years.sort();
  }, [holidaysState.byYear]);

  useEffect(() => {
    if (!holidayYears.includes(selectedHolidayYear) && holidayYears.length > 0) {
      setSelectedHolidayYear(holidayYears[0]);
    }
  }, [holidayYears, selectedHolidayYear]);

  const activeYearHolidayDates = useMemo(
    () => holidaysState.byYear[selectedHolidayYear] || [],
    [holidaysState.byYear, selectedHolidayYear]
  );

  const visaCodeOptions = useMemo(() => {
    const seen = new Set<string>();
    const options: { code: string; name: string }[] = [];
    visaTypes.forEach((v) => {
      const code = extractVisaCode(v.code);
      if (!code || seen.has(code)) return;
      seen.add(code);
      options.push({ code, name: v.name || '' });
    });
    return options;
  }, [visaTypes]);

  const filteredRules = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return rules;
    return rules.filter((r) => {
      const hay = [
        r.taskContent || '',
        ...(r.currentVisaTypes || []),
        ...(r.targetVisaTypes || []),
        formatEApplicationResultLabel(r.result),
        formatEApplicationMethodLabel(r.applicationMethod),
        formatDayOfWeekPolicyLabel(r.dayOfWeekPolicy),
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [rules, searchTerm]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      const [list, hState] = await Promise.all([
        fetchEApplicationRules({ forceRefresh: true }),
        fetchEApplicationHolidays({ forceRefresh: true }),
      ]);
      setRules(list);
      setHolidaysState(hState);
      onToast({ message: '전자민원 조건표를 새로고침했습니다.', type: 'success' });
    } catch {
      onToast({ message: '새로고침에 실패했습니다.', type: 'error' });
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleAddHoliday = async (e: React.FormEvent) => {
    e.preventDefault();
    const dateVal = newHolidayDate.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateVal)) {
      onToast({ message: '공휴일 날짜를 선택해 주세요.', type: 'error' });
      return;
    }

    setIsHolidayMutating(true);
    try {
      const next = await addEApplicationHoliday(
        dateVal,
        newHolidayLabel.trim(),
        profile.uid
      );
      setHolidaysState(next);
      setSelectedHolidayYear(dateVal.slice(0, 4));
      setNewHolidayDate('');
      setNewHolidayLabel('');
      onToast({ message: `공휴일이 추가되었습니다 (${dateVal}).`, type: 'success' });
    } catch {
      onToast({ message: '공휴일 추가 중 오류가 발생했습니다.', type: 'error' });
    } finally {
      setIsHolidayMutating(false);
    }
  };

  const handleRemoveHoliday = async (dateStr: string) => {
    setIsHolidayMutating(true);
    try {
      const next = await removeEApplicationHoliday(dateStr, profile.uid);
      setHolidaysState(next);
      onToast({ message: `공휴일이 삭제되었습니다 (${dateStr}).`, type: 'success' });
    } catch {
      onToast({ message: '공휴일 삭제 중 오류가 발생했습니다.', type: 'error' });
    } finally {
      setIsHolidayMutating(false);
    }
  };

  const openCreateModal = () => {
    setEditingRule(null);
    setFormTaskContent(visaTaskContents[0]?.content || '');
    setFormCurrentVisas([]);
    setFormCurrentVisaInput('');
    setFormTargetVisas([]);
    setFormTargetVisaInput('');
    setFormResult('possible');
    setFormApplicationMethod('');
    setFormDayOfWeekPolicy('');
    setIsFormOpen(true);
  };

  const openEditModal = (rule: EApplicationRule) => {
    setEditingRule(rule);
    setFormTaskContent(rule.taskContent || '');
    setFormCurrentVisas(normalizeVisaCodeList(rule.currentVisaTypes));
    setFormCurrentVisaInput('');
    setFormTargetVisas(normalizeVisaCodeList(rule.targetVisaTypes));
    setFormTargetVisaInput('');
    setFormResult(rule.result === 'impossible' ? 'impossible' : 'possible');
    setFormApplicationMethod(
      rule.applicationMethod === 'e_only' ? 'e_only' : ''
    );
    setFormDayOfWeekPolicy(
      rule.dayOfWeekPolicy === 'birth_year_5day' ? 'birth_year_5day' : ''
    );
    setIsFormOpen(true);
  };

  const appendVisaCodes = (
    raw: string,
    setter: React.Dispatch<React.SetStateAction<string[]>>,
    clearInput: () => void
  ) => {
    const parsed = parseVisaCodesCell(raw);
    if (parsed.length === 0) return;
    setter((prev) => normalizeVisaCodeList([...prev, ...parsed]));
    clearInput();
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    const taskContent = normalizeTaskContentKey(formTaskContent);
    if (!taskContent) {
      onToast({ message: '업무내용을 선택하거나 입력해 주세요.', type: 'error' });
      return;
    }

    const currentVisaTypes = normalizeVisaCodeList([
      ...formCurrentVisas,
      ...parseVisaCodesCell(formCurrentVisaInput),
    ]);
    const targetVisaTypes = normalizeVisaCodeList([
      ...formTargetVisas,
      ...parseVisaCodesCell(formTargetVisaInput),
    ]);

    const input: EApplicationRuleInput = {
      taskContent,
      currentVisaTypes,
      targetVisaTypes,
      result: formResult,
      applicationMethod: formApplicationMethod,
      dayOfWeekPolicy: formDayOfWeekPolicy,
    };

    setIsSaving(true);
    try {
      if (editingRule) {
        await updateEApplicationRule(editingRule.id, input, profile.uid);
        onToast({ message: '전자민원 조건이 수정되었습니다.', type: 'success' });
      } else {
        await createEApplicationRule(input, profile.uid);
        onToast({ message: '전자민원 조건이 등록되었습니다.', type: 'success' });
      }
      setIsFormOpen(false);
    } catch {
      onToast({ message: '저장 중 오류가 발생했습니다.', type: 'error' });
    } finally {
      setIsSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      await deleteEApplicationRule(deleteTarget.id);
      onToast({ message: '전자민원 조건이 삭제되었습니다.', type: 'success' });
      setDeleteTarget(null);
    } catch {
      onToast({ message: '삭제 중 오류가 발생했습니다.', type: 'error' });
    } finally {
      setIsDeleting(false);
    }
  };

  // Excel Export
  const handleExportExcel = () => {
    const headers = [
      'ID',
      '업무내용',
      '현재 체류자격',
      '희망 체류자격',
      '결과',
      '신청방식',
      '요일제',
    ];
    const rows = rules.map((r) => ({
      ID: r.id,
      업무내용: r.taskContent || '',
      '현재 체류자격': serializeVisaCodes(r.currentVisaTypes),
      '희망 체류자격': serializeVisaCodes(r.targetVisaTypes),
      결과: formatEApplicationResultLabel(r.result),
      신청방식: formatEApplicationMethodLabel(r.applicationMethod),
      요일제: formatDayOfWeekPolicyLabel(r.dayOfWeekPolicy),
    }));

    const worksheet = XLSX.utils.json_to_sheet(rows, { header: headers });
    worksheet['!cols'] = [
      { wch: 22 },
      { wch: 28 },
      { wch: 28 },
      { wch: 28 },
      { wch: 10 },
      { wch: 14 },
      { wch: 16 },
    ];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, '전자민원_조건표');
    const today = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    XLSX.writeFile(workbook, `전자민원_조건표_${today}.xlsx`);
    onToast({ message: 'Excel 파일을 내보냈습니다.', type: 'success' });
  };

  // Blank Template Download
  const handleDownloadBlankTemplate = () => {
    const headers = [
      'ID',
      '업무내용',
      '현재 체류자격',
      '희망 체류자격',
      '결과',
      '신청방식',
      '요일제',
    ];
    const worksheet = XLSX.utils.aoa_to_sheet([headers]);
    worksheet['!cols'] = [
      { wch: 18 },
      { wch: 28 },
      { wch: 28 },
      { wch: 28 },
      { wch: 10 },
      { wch: 14 },
      { wch: 16 },
    ];
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, '전자민원_조건표_양식');
    XLSX.writeFile(workbook, '전자민원_조건표_양식.xlsx');
  };

  // Excel Import (backwards compatible with legacy files without 신청방식/요일제)
  const handleOpenImportModal = () => {
    setImportFileName('');
    setImportRows([]);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
    setIsImportModalOpen(true);
  };

  const handleImportFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportFileName(file.name);

    try {
      const arrayBuffer = await file.arrayBuffer();
      const workbook = XLSX.read(arrayBuffer, { type: 'array' });
      const firstSheetName = workbook.SheetNames[0];
      if (!firstSheetName) {
        onToast({ message: '엑셀 시트를 찾을 수 없습니다.', type: 'error' });
        return;
      }
      const worksheet = workbook.Sheets[firstSheetName];
      const rawJson = XLSX.utils.sheet_to_json<Record<string, any>>(worksheet, {
        defval: '',
      });

      const existingById = new Map<string, EApplicationRule>(
        rules.map((r) => [r.id, r])
      );
      const existingBySig = new Map<string, EApplicationRule>();
      rules.forEach((r) => {
        const sig = buildEApplicationRuleSignature({
          taskContent: r.taskContent,
          currentVisaTypes: r.currentVisaTypes,
          targetVisaTypes: r.targetVisaTypes,
        });
        if (!existingBySig.has(sig)) {
          existingBySig.set(sig, r);
        }
      });

      const seenTargetIds = new Set<string>();
      const seenNewSigs = new Set<string>();
      const parsed: ParsedRuleImportRow[] = [];

      rawJson.forEach((row, idx) => {
        const rowNumber = idx + 2;
        const rawId = getCellValue(row, ['ID', 'id']);
        const rawTaskContent = getCellValue(row, ['업무내용', '업무 내용']);
        const rawCurrentVisas = getCellValue(row, [
          '현재 체류자격',
          '현재체류자격',
          '현재자격',
        ]);
        const rawTargetVisas = getCellValue(row, [
          '희망 체류자격',
          '희망체류자격',
          '희망자격',
        ]);
        const rawResult = getCellValue(row, ['결과', '가능여부']);
        const rawApplicationMethod = getCellValue(row, ['신청방식', '신청 방식']);
        const rawDayOfWeekPolicy = getCellValue(row, ['요일제', '신청 요일제']);

        if (
          !rawId &&
          !rawTaskContent &&
          !rawCurrentVisas &&
          !rawTargetVisas &&
          !rawResult &&
          !rawApplicationMethod &&
          !rawDayOfWeekPolicy
        ) {
          return;
        }

        const taskContent = normalizeTaskContentKey(rawTaskContent);
        if (!taskContent) {
          parsed.push({
            rowNumber,
            status: 'error',
            reason: '업무내용이 비어 있습니다.',
            rawTaskContent,
            rawCurrentVisas,
            rawTargetVisas,
            rawResult,
            rawApplicationMethod,
            rawDayOfWeekPolicy,
          });
          return;
        }

        const parsedResult = parseEApplicationResultLabel(rawResult);
        if (!parsedResult) {
          parsed.push({
            rowNumber,
            status: 'error',
            reason: "결과는 '가능' 또는 '불가'여야 합니다.",
            rawTaskContent,
            rawCurrentVisas,
            rawTargetVisas,
            rawResult,
            rawApplicationMethod,
            rawDayOfWeekPolicy,
          });
          return;
        }

        const parsedMethod = parseEApplicationMethodLabel(rawApplicationMethod);
        if (parsedMethod === null) {
          parsed.push({
            rowNumber,
            status: 'error',
            reason: "신청방식은 비워두거나 '전자민원만'이어야 합니다.",
            rawTaskContent,
            rawCurrentVisas,
            rawTargetVisas,
            rawResult,
            rawApplicationMethod,
            rawDayOfWeekPolicy,
          });
          return;
        }

        const parsedDayPolicy = parseDayOfWeekPolicyLabel(rawDayOfWeekPolicy);
        if (parsedDayPolicy === null) {
          parsed.push({
            rowNumber,
            status: 'error',
            reason: "요일제는 비워두거나 '출생연도 5부제'여야 합니다.",
            rawTaskContent,
            rawCurrentVisas,
            rawTargetVisas,
            rawResult,
            rawApplicationMethod,
            rawDayOfWeekPolicy,
          });
          return;
        }

        const currentVisaTypes = parseVisaCodesCell(rawCurrentVisas);
        const targetVisaTypes = parseVisaCodesCell(rawTargetVisas);

        const input: EApplicationRuleInput = {
          taskContent,
          currentVisaTypes,
          targetVisaTypes,
          result: parsedResult,
          applicationMethod: parsedMethod,
          dayOfWeekPolicy: parsedDayPolicy,
        };

        const sig = buildEApplicationRuleSignature(input);
        let matched: EApplicationRule | undefined;
        let matchReason = '';

        if (rawId) {
          const byId = existingById.get(rawId);
          if (byId) {
            matched = byId;
            matchReason = 'ID 일치 (갱신)';
          }
        } else {
          const bySig = existingBySig.get(sig);
          if (bySig) {
            matched = bySig;
            matchReason = '조건 일치 (갱신)';
          }
        }

        if (matched) {
          if (seenTargetIds.has(matched.id)) {
            parsed.push({
              rowNumber,
              status: 'error',
              reason: '파일 내 동일한 기존 조건이 중복되었습니다.',
              rawTaskContent,
              rawCurrentVisas,
              rawTargetVisas,
              rawResult,
              rawApplicationMethod,
              rawDayOfWeekPolicy,
            });
            return;
          }
          seenTargetIds.add(matched.id);
          parsed.push({
            rowNumber,
            status: 'update',
            reason: matchReason,
            targetId: matched.id,
            input,
            rawTaskContent,
            rawCurrentVisas,
            rawTargetVisas,
            rawResult,
            rawApplicationMethod,
            rawDayOfWeekPolicy,
          });
        } else {
          if (seenNewSigs.has(sig)) {
            parsed.push({
              rowNumber,
              status: 'error',
              reason: '파일 내 동일한 조건이 중복되었습니다.',
              rawTaskContent,
              rawCurrentVisas,
              rawTargetVisas,
              rawResult,
              rawApplicationMethod,
              rawDayOfWeekPolicy,
            });
            return;
          }
          seenNewSigs.add(sig);
          parsed.push({
            rowNumber,
            status: 'create',
            reason: '신규 등록',
            input,
            rawTaskContent,
            rawCurrentVisas,
            rawTargetVisas,
            rawResult,
            rawApplicationMethod,
            rawDayOfWeekPolicy,
          });
        }
      });

      setImportRows(parsed);
      if (parsed.length === 0) {
        onToast({ message: '가져올 데이터가 없습니다.', type: 'info' });
      }
    } catch (err) {
      console.error('[EApplicationRules] Excel parse error:', err);
      onToast({
        message: '엑셀 파일을 읽는 중 오류가 발생했습니다.',
        type: 'error',
      });
    }
  };

  const importSummary = useMemo(() => {
    let createCount = 0;
    let updateCount = 0;
    let errorCount = 0;
    importRows.forEach((r) => {
      if (r.status === 'create') createCount += 1;
      else if (r.status === 'update') updateCount += 1;
      else errorCount += 1;
    });
    return { createCount, updateCount, errorCount };
  }, [importRows]);

  const handleExecuteImport = async () => {
    const validItems: BatchUpsertEApplicationRuleItem[] = importRows
      .filter((r) => (r.status === 'create' || r.status === 'update') && r.input)
      .map((r) => ({
        action: r.status === 'update' ? 'update' : 'create',
        targetId: r.targetId,
        input: r.input!,
      }));

    if (validItems.length === 0) return;

    setIsImporting(true);
    try {
      const result = await batchUpsertEApplicationRules(validItems, profile.uid);
      onToast({
        message: `가져오기 완료: 신규 ${result.created}건, 갱신 ${result.updated}건`,
        type: 'success',
      });
      setIsImportModalOpen(false);
    } catch {
      onToast({
        message: '가져오기 저장 중 오류가 발생했습니다.',
        type: 'error',
      });
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div className="p-6 bg-white dark:bg-neutral-900 border-t border-neutral-200 dark:border-neutral-800 space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-sm">
          <Search
            size={16}
            className="absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-400"
          />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="업무내용, 체류자격, 신청방식, 요일제 검색..."
            className="w-full pl-9 pr-8 py-2 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-600 cursor-pointer"
            >
              <X size={14} />
            </button>
          )}
        </div>

        <div className="flex items-center gap-2 self-end sm:self-auto">
          <button
            type="button"
            onClick={handleRefresh}
            disabled={isRefreshing}
            title="새로고침"
            className="p-2.5 bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300 rounded-xl hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw size={18} className={cn(isRefreshing && 'animate-spin')} />
          </button>
          <button
            type="button"
            onClick={handleExportExcel}
            title="Excel 내보내기"
            className="bg-emerald-50 text-emerald-500 dark:bg-emerald-900/20 dark:text-emerald-400 p-2.5 rounded-xl hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition-colors flex items-center justify-center shrink-0 cursor-pointer"
          >
            <Download size={20} />
          </button>
          <button
            type="button"
            onClick={handleOpenImportModal}
            title="Excel 가져오기"
            className="bg-sky-50 text-sky-500 dark:bg-sky-900/20 dark:text-sky-400 p-2.5 rounded-xl hover:bg-sky-100 dark:hover:bg-sky-900/40 transition-colors flex items-center justify-center shrink-0 cursor-pointer"
          >
            <Upload size={20} />
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            title="조건 등록"
            className="p-2.5 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors shadow-sm shadow-blue-200 dark:shadow-none cursor-pointer"
          >
            <Plus size={20} />
          </button>
        </div>
      </div>

      <p className="text-xs text-neutral-500 dark:text-neutral-400">
        체류자격을 비우면 상관없음으로 처리됩니다. 상위 자격(예: E-7)은 세부 자격(E-7-1 등)을 포함하며, 여러 조건이 동시에 맞으면 &apos;불가&apos;가 우선합니다.
      </p>

      {/* Rules Table */}
      {isLoading ? (
        <div className="flex items-center justify-center py-10">
          <div className="w-6 h-6 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
        </div>
      ) : filteredRules.length === 0 ? (
        <div className="text-center py-10 text-sm text-neutral-500 dark:text-neutral-400 border border-dashed border-neutral-200 dark:border-neutral-800 rounded-2xl">
          {searchTerm
            ? '검색 조건에 맞는 전자민원 조건이 없습니다.'
            : '등록된 전자민원 조건이 없습니다.'}
        </div>
      ) : (
        <div className="border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-neutral-50 dark:bg-neutral-800/70 text-xs font-bold text-neutral-500 dark:text-neutral-400 border-b border-neutral-200 dark:border-neutral-800">
                <tr>
                  <th className="px-4 py-3">업무내용</th>
                  <th className="px-4 py-3">현재 체류자격</th>
                  <th className="px-4 py-3">희망 체류자격</th>
                  <th className="px-4 py-3 w-20">결과</th>
                  <th className="px-4 py-3 w-28">신청방식</th>
                  <th className="px-4 py-3 w-32">요일제</th>
                  <th className="px-4 py-3 w-20 text-right">관리</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                {filteredRules.map((rule) => (
                  <tr
                    key={rule.id}
                    className="hover:bg-neutral-50/70 dark:hover:bg-neutral-800/40 transition-colors"
                  >
                    <td className="px-4 py-3 font-semibold text-neutral-900 dark:text-white">
                      {rule.taskContent}
                    </td>
                    <td className="px-4 py-3">
                      {rule.currentVisaTypes && rule.currentVisaTypes.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {rule.currentVisaTypes.map((code) => (
                            <span
                              key={code}
                              className="px-2 py-0.5 text-xs font-semibold rounded-md bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-200 border border-neutral-200/70 dark:border-neutral-700"
                            >
                              {code}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="text-xs text-neutral-400">상관없음</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {rule.targetVisaTypes && rule.targetVisaTypes.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {rule.targetVisaTypes.map((code) => (
                            <span
                              key={code}
                              className="px-2 py-0.5 text-xs font-semibold rounded-md bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 border border-blue-200/70 dark:border-blue-800/60"
                            >
                              {code}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="text-xs text-neutral-400">상관없음</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {rule.result === 'possible' ? (
                        <span className="inline-flex items-center px-2 py-0.5 text-xs font-bold rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800">
                          가능
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2 py-0.5 text-xs font-bold rounded-md bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800">
                          불가
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {rule.applicationMethod === 'e_only' ? (
                        <span className="inline-flex items-center px-2 py-0.5 text-xs font-semibold rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800 whitespace-nowrap">
                          전자민원만
                        </span>
                      ) : (
                        <span className="text-xs text-neutral-400">-</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {rule.dayOfWeekPolicy === 'birth_year_5day' ? (
                        <span className="inline-flex items-center px-2 py-0.5 text-xs font-semibold rounded-md bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800 whitespace-nowrap">
                          출생연도 5부제
                        </span>
                      ) : (
                        <span className="text-xs text-neutral-400">-</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditModal(rule)}
                          title="수정"
                          className="p-1.5 text-neutral-400 hover:text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-900/30 rounded-lg transition-colors cursor-pointer"
                        >
                          <Edit2 size={14} />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(rule)}
                          title="삭제"
                          className="p-1.5 text-neutral-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors cursor-pointer"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Holiday Management (for 5-day schedule) */}
      <div className="p-4 sm:p-5 bg-neutral-50 dark:bg-neutral-800/40 border border-neutral-200 dark:border-neutral-800 rounded-2xl space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Calendar size={16} className="text-blue-600 dark:text-blue-400 shrink-0" />
            <div>
              <h4 className="text-sm font-bold text-neutral-900 dark:text-white">
                요일제 공휴일 관리 (임시공휴일 포함)
              </h4>
              <p className="text-xs text-neutral-500 dark:text-neutral-400">
                해당 요일이 공휴일이면 다음 주 해당 요일로 건너뜁니다. 공휴일 목록이 없는 연도는 날짜 옆에 &apos;공휴일 확인 필요&apos;가 표시됩니다.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {holidayYears.map((yr) => (
              <button
                key={yr}
                type="button"
                onClick={() => setSelectedHolidayYear(yr)}
                className={cn(
                  'px-2.5 py-1 rounded-lg text-xs font-bold transition-colors cursor-pointer',
                  selectedHolidayYear === yr
                    ? 'bg-blue-600 text-white'
                    : 'bg-white dark:bg-neutral-900 text-neutral-600 dark:text-neutral-300 border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800'
                )}
              >
                {yr}년 ({(holidaysState.byYear[yr] || []).length})
              </button>
            ))}
          </div>
        </div>

        <form
          onSubmit={handleAddHoliday}
          className="flex flex-col sm:flex-row gap-2"
        >
          <input
            type="date"
            value={newHolidayDate}
            onChange={(e) => setNewHolidayDate(e.target.value)}
            required
            className="sm:w-44 p-2 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl text-xs font-medium focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
          />
          <input
            type="text"
            value={newHolidayLabel}
            onChange={(e) => setNewHolidayLabel(e.target.value)}
            placeholder="명칭 (선택, 예: 임시공휴일)"
            maxLength={60}
            className="flex-1 p-2 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl text-xs focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
          />
          <button
            type="submit"
            disabled={isHolidayMutating || !newHolidayDate}
            title="공휴일 추가"
            aria-label="공휴일 추가"
            className="flex items-center justify-center p-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors shadow-sm disabled:opacity-50 disabled:cursor-not-allowed shrink-0 cursor-pointer"
          >
            <Plus size={16} />
          </button>
        </form>

        {activeYearHolidayDates.length === 0 ? (
          <p className="text-xs text-neutral-400 py-2">
            {selectedHolidayYear}년에 등록된 공휴일이 없습니다.
          </p>
        ) : (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {activeYearHolidayDates.map((dateStr) => {
              const label = holidaysState.labels[dateStr];
              return (
                <span
                  key={dateStr}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg bg-white dark:bg-neutral-900 text-neutral-700 dark:text-neutral-200 border border-neutral-200 dark:border-neutral-700"
                >
                  <span>{formatHolidayDateWithWeekday(dateStr)}</span>
                  {label && (
                    <span className="text-[11px] text-neutral-400">
                      {label}
                    </span>
                  )}
                  <button
                    type="button"
                    disabled={isHolidayMutating}
                    onClick={() => handleRemoveHoliday(dateStr)}
                    title="공휴일 삭제"
                    className="text-neutral-400 hover:text-red-500 transition-colors cursor-pointer disabled:opacity-40"
                  >
                    <X size={12} />
                  </button>
                </span>
              );
            })}
          </div>
        )}
      </div>

      {/* Create / Edit Rule Modal */}
      <AnimatePresence>
        {isFormOpen && (
          <div className="fixed inset-0 z-[150] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white dark:bg-neutral-900 w-full max-w-lg max-h-[90vh] rounded-3xl shadow-2xl border border-neutral-200 dark:border-neutral-800 flex flex-col overflow-hidden"
            >
              <div className="p-5 sm:p-6 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between shrink-0">
                <h3 className="text-lg font-bold text-neutral-900 dark:text-white">
                  {editingRule ? '전자민원 조건 수정' : '전자민원 조건 등록'}
                </h3>
                <button
                  type="button"
                  onClick={() => setIsFormOpen(false)}
                  className="p-2 text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>

              <form
                onSubmit={handleSaveForm}
                className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4"
              >
                {/* 업무내용 */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                    업무내용 <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    list="eapp-task-content-options"
                    value={formTaskContent}
                    onChange={(e) => setFormTaskContent(e.target.value)}
                    placeholder="업무내용 선택 또는 입력"
                    className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                  />
                  <datalist id="eapp-task-content-options">
                    {visaTaskContents.map((tc) => (
                      <option key={tc.id} value={tc.content} />
                    ))}
                  </datalist>
                  {visaTaskContents.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-1">
                      {visaTaskContents.map((tc) => (
                        <button
                          key={tc.id}
                          type="button"
                          onClick={() => setFormTaskContent(tc.content)}
                          className={cn(
                            'px-2 py-0.5 text-[11px] rounded-md border transition-colors cursor-pointer',
                            normalizeTaskContentKey(formTaskContent) ===
                              normalizeTaskContentKey(tc.content)
                              ? 'bg-blue-50 text-blue-700 border-blue-300 dark:bg-blue-900/40 dark:text-blue-300 dark:border-blue-700 font-bold'
                              : 'bg-neutral-50 text-neutral-600 border-neutral-200 hover:bg-neutral-100 dark:bg-neutral-800 dark:text-neutral-300 dark:border-neutral-700'
                          )}
                        >
                          {tc.content}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* 현재 체류자격 */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                    현재 체류자격 (여러 개 가능, 비우면 상관없음)
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      list="eapp-visa-code-options"
                      value={formCurrentVisaInput}
                      onChange={(e) => setFormCurrentVisaInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          appendVisaCodes(
                            formCurrentVisaInput,
                            setFormCurrentVisas,
                            () => setFormCurrentVisaInput('')
                          );
                        }
                      }}
                      placeholder="예: D-2, E-7 (쉼표/세미콜론으로 여러 개)"
                      className="flex-1 p-2.5 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        appendVisaCodes(
                          formCurrentVisaInput,
                          setFormCurrentVisas,
                          () => setFormCurrentVisaInput('')
                        )
                      }
                      title="추가"
                      aria-label="추가"
                      className="flex items-center justify-center p-2.5 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors shadow-sm shrink-0 cursor-pointer"
                    >
                      <Plus size={20} />
                    </button>
                  </div>
                  {formCurrentVisas.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {formCurrentVisas.map((code) => (
                        <span
                          key={`cur-${code}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg bg-neutral-100 dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200 border border-neutral-200 dark:border-neutral-700"
                        >
                          {code}
                          <button
                            type="button"
                            onClick={() =>
                              setFormCurrentVisas((prev) =>
                                prev.filter((c) => c !== code)
                              )
                            }
                            className="text-neutral-400 hover:text-red-500 cursor-pointer"
                          >
                            <X size={12} />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* 희망 체류자격 */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                    희망 체류자격 (여러 개 가능, 비우면 상관없음)
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      list="eapp-visa-code-options"
                      value={formTargetVisaInput}
                      onChange={(e) => setFormTargetVisaInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          appendVisaCodes(
                            formTargetVisaInput,
                            setFormTargetVisas,
                            () => setFormTargetVisaInput('')
                          );
                        }
                      }}
                      placeholder="예: E-7, F-2 (쉼표/세미콜론으로 여러 개)"
                      className="flex-1 p-2.5 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        appendVisaCodes(
                          formTargetVisaInput,
                          setFormTargetVisas,
                          () => setFormTargetVisaInput('')
                        )
                      }
                      title="추가"
                      aria-label="추가"
                      className="flex items-center justify-center p-2.5 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors shadow-sm shrink-0 cursor-pointer"
                    >
                      <Plus size={20} />
                    </button>
                  </div>
                  {formTargetVisas.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {formTargetVisas.map((code) => (
                        <span
                          key={`tgt-${code}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded-lg bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800"
                        >
                          {code}
                          <button
                            type="button"
                            onClick={() =>
                              setFormTargetVisas((prev) =>
                                prev.filter((c) => c !== code)
                              )
                            }
                            className="text-blue-400 hover:text-red-500 cursor-pointer"
                          >
                            <X size={12} />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <datalist id="eapp-visa-code-options">
                  {visaCodeOptions.map((v) => (
                    <option
                      key={v.code}
                      value={v.code}
                      label={v.name ? `${v.code} (${v.name})` : v.code}
                    />
                  ))}
                </datalist>

                {/* 결과 */}
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                    결과 <span className="text-red-500">*</span>
                  </label>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setFormResult('possible')}
                      className={cn(
                        'py-2.5 rounded-xl border text-sm font-bold transition-all cursor-pointer',
                        formResult === 'possible'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-400 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-700'
                          : 'bg-neutral-50 text-neutral-500 border-neutral-200 hover:bg-neutral-100 dark:bg-neutral-800 dark:text-neutral-400 dark:border-neutral-700'
                      )}
                    >
                      가능
                    </button>
                    <button
                      type="button"
                      onClick={() => setFormResult('impossible')}
                      className={cn(
                        'py-2.5 rounded-xl border text-sm font-bold transition-all cursor-pointer',
                        formResult === 'impossible'
                          ? 'bg-rose-50 text-rose-700 border-rose-400 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-700'
                          : 'bg-neutral-50 text-neutral-500 border-neutral-200 hover:bg-neutral-100 dark:bg-neutral-800 dark:text-neutral-400 dark:border-neutral-700'
                      )}
                    >
                      불가
                    </button>
                  </div>
                </div>

                {/* 신청방식 & 요일제 */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                      신청방식
                    </label>
                    <select
                      value={formApplicationMethod}
                      onChange={(e) =>
                        setFormApplicationMethod(
                          e.target.value as EApplicationMethod
                        )
                      }
                      className="w-full p-2.5 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                    >
                      <option value="">비움</option>
                      <option value="e_only">전자민원만</option>
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-neutral-500 dark:text-neutral-400">
                      요일제
                    </label>
                    <select
                      value={formDayOfWeekPolicy}
                      onChange={(e) =>
                        setFormDayOfWeekPolicy(
                          e.target.value as EApplicationDayOfWeekPolicy
                        )
                      }
                      className="w-full p-2.5 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                    >
                      <option value="">비움</option>
                      <option value="birth_year_5day">출생연도 5부제</option>
                    </select>
                  </div>
                </div>

                <div className="flex gap-3 pt-3 border-t border-neutral-100 dark:border-neutral-800">
                  <button
                    type="button"
                    onClick={() => setIsFormOpen(false)}
                    className="flex-1 py-3 bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 font-bold rounded-xl hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors text-sm cursor-pointer"
                  >
                    취소
                  </button>
                  <button
                    type="submit"
                    disabled={isSaving}
                    className="flex-1 py-3 bg-blue-600 text-white font-bold rounded-xl hover:bg-blue-700 transition-colors text-sm disabled:opacity-50 cursor-pointer"
                  >
                    {isSaving ? '저장 중...' : editingRule ? '수정 완료' : '등록 완료'}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Excel Import Modal */}
      <AnimatePresence>
        {isImportModalOpen && (
          <div className="fixed inset-0 z-[150] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white dark:bg-neutral-900 w-full max-w-5xl max-h-[90vh] rounded-3xl shadow-2xl border border-neutral-200 dark:border-neutral-800 flex flex-col overflow-hidden"
            >
              <div className="p-5 sm:p-6 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 bg-sky-50 dark:bg-sky-900/30 text-sky-600 dark:text-sky-400 rounded-xl">
                    <FileSpreadsheet size={20} />
                  </div>
                  <div>
                    <h2 className="text-lg font-bold text-neutral-900 dark:text-white">
                      전자민원 조건표 Excel 가져오기
                    </h2>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                      ID 일치 시 갱신, ID가 없으면 동일 조건 일치 시 갱신, 그 외는 신규 등록됩니다. 파일에 없는 기존 조건은 삭제되지 않습니다.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsImportModalOpen(false)}
                  className="p-2 text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="p-5 sm:p-6 space-y-4 overflow-y-auto flex-1">
                <div className="bg-neutral-50 dark:bg-neutral-800/60 border border-neutral-200/80 dark:border-neutral-700 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="text-xs text-neutral-600 dark:text-neutral-300 space-y-1">
                    <p className="font-bold text-neutral-800 dark:text-neutral-100">
                      열 구성: ID, 업무내용, 현재 체류자격, 희망 체류자격, 결과, 신청방식, 요일제
                    </p>
                    <p>
                      체류자격: E-7; F-2 (비우면 상관없음) · 결과: 가능 / 불가 · 신청방식: 비움 / 전자민원만 · 요일제: 비움 / 출생연도 5부제 (예전 5열 파일도 호환)
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleDownloadBlankTemplate}
                    title="빈 양식 내려받기"
                    aria-label="빈 양식 내려받기"
                    className="flex items-center justify-center p-2 bg-emerald-50 text-emerald-500 dark:bg-emerald-900/20 dark:text-emerald-400 rounded-xl hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition-colors cursor-pointer shrink-0"
                  >
                    <Download size={18} />
                  </button>
                </div>

                <div className="flex items-center gap-3">
                  <label
                    title="엑셀 파일 선택"
                    aria-label="엑셀 파일 선택"
                    className="flex items-center justify-center p-2.5 bg-emerald-50 text-emerald-500 dark:bg-emerald-900/20 dark:text-emerald-400 rounded-xl hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition-colors cursor-pointer shrink-0"
                  >
                    <Upload size={20} />
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".xlsx,.xls,.csv"
                      onChange={handleImportFileChange}
                      className="hidden"
                    />
                  </label>
                  <span className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                    {importFileName || '선택된 파일 없음 (.xlsx, .xls, .csv)'}
                  </span>
                </div>

                {importRows.length > 0 && (
                  <>
                    <div className="grid grid-cols-3 gap-3">
                      <div className="p-3 rounded-2xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200/70 dark:border-blue-800/60">
                        <div className="text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                          신규
                        </div>
                        <div className="text-xl font-bold text-blue-700 dark:text-blue-300">
                          {importSummary.createCount}건
                        </div>
                      </div>
                      <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/70 dark:border-amber-800/60">
                        <div className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                          갱신
                        </div>
                        <div className="text-xl font-bold text-amber-700 dark:text-amber-300">
                          {importSummary.updateCount}건
                        </div>
                      </div>
                      <div className="p-3 rounded-2xl bg-red-50 dark:bg-red-950/40 border border-red-200/70 dark:border-red-800/60">
                        <div className="text-[11px] font-semibold text-red-600 dark:text-red-400">
                          오류 (건너뜀)
                        </div>
                        <div className="text-xl font-bold text-red-700 dark:text-red-300">
                          {importSummary.errorCount}건
                        </div>
                      </div>
                    </div>

                    <div className="border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden">
                      <div className="max-h-72 overflow-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-neutral-50 dark:bg-neutral-800 text-neutral-500 dark:text-neutral-400 sticky top-0">
                            <tr>
                              <th className="px-3 py-2.5 font-bold">행</th>
                              <th className="px-3 py-2.5 font-bold">구분</th>
                              <th className="px-3 py-2.5 font-bold">업무내용</th>
                              <th className="px-3 py-2.5 font-bold">현재 체류자격</th>
                              <th className="px-3 py-2.5 font-bold">희망 체류자격</th>
                              <th className="px-3 py-2.5 font-bold">결과</th>
                              <th className="px-3 py-2.5 font-bold">신청방식</th>
                              <th className="px-3 py-2.5 font-bold">요일제</th>
                              <th className="px-3 py-2.5 font-bold">비고</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                            {importRows.map((row) => (
                              <tr
                                key={`rule-import-${row.rowNumber}`}
                                className={cn(
                                  row.status === 'error' &&
                                    'bg-red-50/50 dark:bg-red-950/20'
                                )}
                              >
                                <td className="px-3 py-2 text-neutral-400 font-mono">
                                  {row.rowNumber}
                                </td>
                                <td className="px-3 py-2">
                                  {row.status === 'create' && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-bold bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300">
                                      <CheckCircle2 size={11} /> 신규
                                    </span>
                                  )}
                                  {row.status === 'update' && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-bold bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300">
                                      <RefreshCw size={11} /> 갱신
                                    </span>
                                  )}
                                  {row.status === 'error' && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-bold bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300">
                                      <AlertCircle size={11} /> 오류
                                    </span>
                                  )}
                                </td>
                                <td className="px-3 py-2 font-semibold text-neutral-900 dark:text-white">
                                  {row.rawTaskContent || '-'}
                                </td>
                                <td className="px-3 py-2 text-neutral-600 dark:text-neutral-300">
                                  {row.rawCurrentVisas || '상관없음'}
                                </td>
                                <td className="px-3 py-2 text-neutral-600 dark:text-neutral-300">
                                  {row.rawTargetVisas || '상관없음'}
                                </td>
                                <td className="px-3 py-2 text-neutral-700 dark:text-neutral-200 font-semibold">
                                  {row.rawResult || '-'}
                                </td>
                                <td className="px-3 py-2 text-neutral-600 dark:text-neutral-300">
                                  {row.rawApplicationMethod || '-'}
                                </td>
                                <td className="px-3 py-2 text-neutral-600 dark:text-neutral-300">
                                  {row.rawDayOfWeekPolicy || '-'}
                                </td>
                                <td
                                  className={cn(
                                    'px-3 py-2',
                                    row.status === 'error'
                                      ? 'text-red-600 dark:text-red-400 font-semibold'
                                      : 'text-neutral-500 dark:text-neutral-400'
                                  )}
                                >
                                  {row.reason}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </>
                )}
              </div>

              <div className="p-5 sm:p-6 border-t border-neutral-100 dark:border-neutral-800 flex items-center justify-end gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsImportModalOpen(false)}
                  className="px-5 py-2.5 bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 font-bold rounded-xl hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors text-sm cursor-pointer"
                >
                  닫기
                </button>
                <button
                  type="button"
                  onClick={handleExecuteImport}
                  disabled={
                    isImporting ||
                    importSummary.createCount + importSummary.updateCount === 0
                  }
                  className="px-5 py-2.5 bg-blue-600 text-white font-bold rounded-xl hover:bg-blue-700 transition-colors text-sm disabled:opacity-50 cursor-pointer"
                >
                  {isImporting
                    ? '가져오는 중...'
                    : `가져오기 실행 (신규 ${importSummary.createCount} · 갱신 ${importSummary.updateCount})`}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Delete Confirm Modal */}
      <ConfirmModal
        isOpen={!!deleteTarget}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
        title="전자민원 조건 삭제"
        message={
          deleteTarget
            ? `'${deleteTarget.taskContent}' 전자민원 조건을 삭제하시겠습니까?`
            : ''
        }
        confirmText="삭제"
        type="danger"
        isLoading={isDeleting}
      />
    </div>
  );
}
