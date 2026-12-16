import React, { useState } from 'react';
import {
  X,
  Upload,
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  RefreshCw,
  ShieldAlert,
  ArrowRight,
  Info,
  Check,
  ChevronDown,
  ChevronUp,
  SlidersHorizontal,
  RotateCcw,
} from 'lucide-react';
import { TaskChecklist } from '../types';
import {
  parseAndValidateRequirementsExcel,
  executeRequirementsImport,
  extractExcelHeaders,
  getAutoColumnMapping,
  REQUIREMENTS_COLUMN_DEFS,
  ImportPreviewResult,
  ImportExecutionResult,
} from '../services/requirementsExcelService';

interface RequirementsExcelImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  existingChecklists: TaskChecklist[];
  existingTemplates: any[];
  onSuccess: (message: string) => void;
  onRefreshAfterImport?: () => Promise<void>;
}

export const RequirementsExcelImportModal: React.FC<RequirementsExcelImportModalProps> = ({
  isOpen,
  onClose,
  existingChecklists,
  existingTemplates,
  onSuccess,
  onRefreshAfterImport,
}) => {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [fileHeaders, setFileHeaders] = useState<string[]>([]);
  const [columnMapping, setColumnMapping] = useState<Record<string, string>>({});
  const [isMappingSectionOpen, setIsMappingSectionOpen] = useState(false);
  const [isValidating, setIsValidating] = useState(false);
  const [validationResult, setValidationResult] = useState<ImportPreviewResult | null>(null);
  const [importMode, setImportMode] = useState<'merge' | 'addOnly' | 'replace'>('merge');
  const [replaceConfirmed, setReplaceConfirmed] = useState(false);
  const [mergeLossConfirmed, setMergeLossConfirmed] = useState(false);
  const [isExecuting, setIsExecuting] = useState(false);
  const [executionResult, setExecutionResult] = useState<ImportExecutionResult | null>(null);
  const [refreshState, setRefreshState] = useState<'idle' | 'loading' | 'success' | 'failed'>('idle');
  const [refreshErrorMessage, setRefreshErrorMessage] = useState<string>('');

  if (!isOpen) return null;

  const runValidation = async (file: File, mapping: Record<string, string>) => {
    setIsValidating(true);
    setValidationResult(null);
    setExecutionResult(null);
    try {
      const res = await parseAndValidateRequirementsExcel(
        file,
        existingChecklists,
        existingTemplates,
        mapping
      );
      setValidationResult(res);
    } catch (err) {
      console.error('Validation error:', err);
    } finally {
      setIsValidating(false);
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setSelectedFile(file);
    setReplaceConfirmed(false);
    setMergeLossConfirmed(false);
    setRefreshState('idle');
    setRefreshErrorMessage('');

    try {
      // 1. 헤더 추출
      const headerInfo = await extractExcelHeaders(file);
      setFileHeaders(headerInfo.requirementsColumns);

      // 2. 한글 우선 자동 매핑 생성
      const initialMapping = getAutoColumnMapping(headerInfo.requirementsColumns);
      setColumnMapping(initialMapping);

      // 3. 검증 실행
      await runValidation(file, initialMapping);
    } catch (err) {
      console.error('File parsing error:', err);
    }
  };

  const handleMappingChange = async (key: string, value: string) => {
    const updated = { ...columnMapping, [key]: value };
    setColumnMapping(updated);
    if (selectedFile) {
      await runValidation(selectedFile, updated);
    }
  };

  const handleResetAutoMapping = async () => {
    if (!selectedFile || fileHeaders.length === 0) return;
    const reset = getAutoColumnMapping(fileHeaders);
    setColumnMapping(reset);
    await runValidation(selectedFile, reset);
  };

  const hasMergeItemLossRisk = Boolean(
    validationResult &&
      importMode === 'merge' &&
      (validationResult.summary.totalRemovedReqCount > 0 ||
        validationResult.summary.totalRemovedDocCount > 0 ||
        validationResult.summary.totalUnlinkedFormCount > 0)
  );

  const runPostSaveRefresh = async (successMessage: string) => {
    if (!onRefreshAfterImport) {
      setRefreshState('success');
      onSuccess(successMessage);
      return;
    }
    setRefreshState('loading');
    setRefreshErrorMessage('');
    try {
      await onRefreshAfterImport();
      setRefreshState('success');
      onSuccess(successMessage);
    } catch (err) {
      setRefreshState('failed');
      setRefreshErrorMessage(
        err instanceof Error ? err.message : String(err)
      );
    }
  };

  const handleExecuteImport = async () => {
    if (!validationResult || !validationResult.isValid) return;

    if (importMode === 'replace' && !replaceConfirmed) {
      return;
    }
    if (hasMergeItemLossRisk && !mergeLossConfirmed) {
      return;
    }

    setIsExecuting(true);
    setRefreshState('idle');
    setRefreshErrorMessage('');
    try {
      const res = await executeRequirementsImport(
        validationResult,
        importMode,
        existingChecklists
      );
      setExecutionResult(res);
      if (res.success) {
        await runPostSaveRefresh(res.message);
      }
    } catch (err) {
      console.error('Import execution error:', err);
      setExecutionResult({
        success: false,
        totalReadItems: validationResult.reconstructedChecklists.length,
        newAddedCount: 0,
        updatedCount: 0,
        unchangedCount: 0,
        skippedCount: 0,
        errorCount: 1,
        needsMappingCount: validationResult.summary.needsMappingCount,
        message: `Firestore 저장 실패: ${err instanceof Error ? err.message : String(err)}`,
      });
    } finally {
      setIsExecuting(false);
    }
  };

  const resetModal = () => {
    setSelectedFile(null);
    setFileHeaders([]);
    setColumnMapping({});
    setIsMappingSectionOpen(false);
    setValidationResult(null);
    setExecutionResult(null);
    setReplaceConfirmed(false);
    setMergeLossConfirmed(false);
    setRefreshState('idle');
    setRefreshErrorMessage('');
    onClose();
  };

  // Group definitions for mapping UI
  const groups: { id: string; title: string; countBadge?: string }[] = [
    { id: 'mandatory', title: '1. 필수 기본 항목', countBadge: '8개 (필수)' },
    { id: 'content', title: '2. 요건 및 서류 내용', countBadge: '5개' },
    { id: 'form', title: '3. 서식 연동 항목', countBadge: '6개' },
    { id: 'hierarchy', title: '4. 계층 및 택일 그룹', countBadge: '6개' },
    { id: 'meta', title: '5. 순서 및 메타 속성', countBadge: '7개' },
  ];

  const mappedCount = Object.values(columnMapping).filter(Boolean).length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="flex items-center justify-between p-6 border-b border-neutral-200 dark:border-neutral-800">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 rounded-xl">
              <FileSpreadsheet size={24} />
            </div>
            <div>
              <h2 className="text-xl font-bold dark:text-white">
                요건 및 제출서류 Excel 가져오기
              </h2>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                4개 시트(Requirements, FormLinks, Metadata, ImportGuide) 구조의 엑셀 데이터 이전
              </p>
            </div>
          </div>
          <button
            onClick={resetModal}
            className="p-2 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 rounded-xl hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors"
          >
            <X size={20} />
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Step 1: File Selection Area */}
          {!executionResult && (
            <div className="border-2 border-dashed border-neutral-300 dark:border-neutral-700 hover:border-emerald-500 dark:hover:border-emerald-500 rounded-2xl p-6 text-center transition-colors bg-neutral-50/50 dark:bg-neutral-800/20">
              <input
                type="file"
                id="excel-requirements-input"
                accept=".xlsx,.xls"
                className="hidden"
                onChange={handleFileChange}
              />
              <label
                htmlFor="excel-requirements-input"
                className="cursor-pointer flex flex-col items-center gap-3"
              >
                <Upload size={36} className="text-emerald-500 dark:text-emerald-400 animate-bounce" />
                <div>
                  <span className="font-semibold text-neutral-800 dark:text-neutral-200">
                    {selectedFile ? selectedFile.name : 'Excel (.xlsx) 파일을 클릭하거나 드래그하여 업로드하세요'}
                  </span>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
                    한글 헤더(원본문서ID, 요건ID 등) 및 기존 영문 헤더 4개 시트 모두 자동 지원
                  </p>
                </div>
              </label>
            </div>
          )}

          {/* Column Mapping UI (Collapsible Section) */}
          {selectedFile && fileHeaders.length > 0 && !executionResult && (
            <div className="bg-neutral-50 dark:bg-neutral-800/40 border border-neutral-200 dark:border-neutral-700 rounded-2xl p-4 transition-all">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 rounded-xl">
                    <SlidersHorizontal size={18} />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sm text-neutral-800 dark:text-neutral-100">
                        업로드 컬럼 매핑 설정
                      </span>
                      <span className="px-2 py-0.5 bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 text-[11px] font-bold rounded-full">
                        {mappedCount} / {REQUIREMENTS_COLUMN_DEFS.length}개 필드 매핑됨
                      </span>
                    </div>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                      Excel 헤더를 한글명으로 자동 매핑했습니다. 필요 시 변경하거나 '매핑 안 함'을 선택하세요.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleResetAutoMapping}
                    className="flex items-center gap-1 text-xs px-2.5 py-1.5 text-neutral-600 dark:text-neutral-300 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-700 transition-colors"
                    title="한글 우선 자동 매핑으로 재설정"
                  >
                    <RotateCcw size={13} />
                    <span>자동 매핑 초기화</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsMappingSectionOpen(!isMappingSectionOpen)}
                    className="flex items-center gap-1 text-xs font-semibold px-3 py-1.5 text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/40 rounded-lg hover:bg-blue-100 dark:hover:bg-blue-900/50 transition-colors"
                  >
                    <span>{isMappingSectionOpen ? '매핑 접기' : '매핑 확인 및 변경'}</span>
                    {isMappingSectionOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                  </button>
                </div>
              </div>

              {/* Expanded Mapping Grids */}
              {isMappingSectionOpen && (
                <div className="mt-4 pt-4 border-t border-neutral-200 dark:border-neutral-700 space-y-5 max-h-96 overflow-y-auto pr-1">
                  {groups.map((group) => {
                    const fields = REQUIREMENTS_COLUMN_DEFS.filter((d) => d.group === group.id);
                    if (fields.length === 0) return null;

                    return (
                      <div key={group.id} className="space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-neutral-700 dark:text-neutral-300 flex items-center gap-1.5">
                            {group.title}
                          </span>
                          <span className="text-[11px] text-neutral-400 dark:text-neutral-500">
                            {group.countBadge}
                          </span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                          {fields.map((def) => {
                            const currentValue = columnMapping[def.key as string] || '';
                            const isMapped = Boolean(currentValue);

                            return (
                              <div
                                key={def.key as string}
                                className={`p-2.5 rounded-xl border transition-colors ${
                                  isMapped
                                    ? 'bg-white dark:bg-neutral-900 border-neutral-200 dark:border-neutral-800'
                                    : 'bg-neutral-100/60 dark:bg-neutral-800/40 border-dashed border-neutral-300 dark:border-neutral-700'
                                }`}
                              >
                                <div className="flex items-center justify-between mb-1.5">
                                  <label className="text-xs font-semibold text-neutral-800 dark:text-neutral-200 flex items-center gap-1">
                                    <span>{def.label}</span>
                                    {def.required ? (
                                      <span className="text-[10px] text-red-500 font-bold">(필수)</span>
                                    ) : (
                                      <span className="text-[10px] text-neutral-400">(선택)</span>
                                    )}
                                  </label>
                                  <span className="text-[10px] font-mono text-neutral-400">
                                    {def.key as string}
                                  </span>
                                </div>
                                <select
                                  value={currentValue}
                                  onChange={(e) => handleMappingChange(def.key as string, e.target.value)}
                                  className={`w-full text-xs p-2 rounded-lg border outline-none transition-all ${
                                    isMapped
                                      ? 'bg-neutral-50 dark:bg-neutral-800 border-neutral-200 dark:border-neutral-700 text-neutral-800 dark:text-neutral-100 font-medium'
                                      : 'bg-white dark:bg-neutral-900 border-neutral-300 dark:border-neutral-700 text-neutral-400 italic'
                                  }`}
                                >
                                  <option value="">매핑 안 함</option>
                                  {fileHeaders.map((col) => (
                                    <option key={col} value={col}>
                                      {col}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Validation Loading State */}
          {isValidating && (
            <div className="flex items-center justify-center p-8 text-neutral-600 dark:text-neutral-300 gap-3">
              <RefreshCw size={24} className="animate-spin text-emerald-500" />
              <span className="font-medium text-sm">
                Excel 파일 구조 및 10단계 무결성 검증을 진행 중입니다...
              </span>
            </div>
          )}

          {/* Validation & Preview Result */}
          {validationResult && !executionResult && (
            <div className="space-y-6">
              {/* Validation Summary Bar */}
              <div
                className={`p-4 rounded-xl border flex items-start gap-3 ${
                  validationResult.isValid
                    ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/50 text-emerald-900 dark:text-emerald-200'
                    : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800/50 text-red-900 dark:text-red-200'
                }`}
              >
                {validationResult.isValid ? (
                  <CheckCircle2 size={22} className="text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle size={22} className="text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                )}
                <div className="flex-1 text-sm">
                  <div className="font-bold text-base mb-1">
                    {validationResult.isValid
                      ? '데이터 검증 통과 (Firestore 저장 준비 완료)'
                      : '데이터 검증 실패 (저장이 차단되었습니다)'}
                  </div>
                  <p className="opacity-90">
                    {validationResult.isValid
                      ? '총 10단계 검증(구조, ID, 관계, 타입, 서식 매핑)을 오류 없이 통과했습니다.'
                      : '엑셀 파일 내용에 심각한 오류가 존재하여 가져오기를 수행할 수 없습니다. 아래 지침을 확인하세요.'}
                  </p>
                </div>
              </div>

              {/* Validation Issues Log */}
              {validationResult.validationIssues.length > 0 && (
                <div className="bg-neutral-50 dark:bg-neutral-800/50 rounded-xl p-4 border border-neutral-200 dark:border-neutral-700 max-h-48 overflow-y-auto space-y-2">
                  <div className="text-xs font-bold text-neutral-500 uppercase tracking-wider mb-2">
                    검증 로그 및 오류 내역 ({validationResult.validationIssues.length}건)
                  </div>
                  {validationResult.validationIssues.map((issue, idx) => (
                    <div
                      key={idx}
                      className={`text-xs p-2 rounded-lg flex items-center gap-2 ${
                        issue.type === 'error'
                          ? 'bg-red-100 dark:bg-red-900/40 text-red-800 dark:text-red-300'
                          : 'bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300'
                      }`}
                    >
                      <span className="font-semibold px-1.5 py-0.5 bg-black/10 rounded">
                        {issue.step}
                      </span>
                      <span>{issue.message}</span>
                    </div>
                  ))}
                </div>
              )}

              {/* Preview Stats Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                <div className="bg-neutral-100 dark:bg-neutral-800 p-3.5 rounded-xl text-center">
                  <div className="text-xs text-neutral-500 dark:text-neutral-400 font-medium">총 체크리스트</div>
                  <div className="text-xl font-extrabold text-neutral-800 dark:text-neutral-100 mt-1">
                    {validationResult.summary.totalItems}건
                  </div>
                </div>
                <div className="bg-emerald-50 dark:bg-emerald-900/20 p-3.5 rounded-xl text-center">
                  <div className="text-xs text-emerald-600 dark:text-emerald-400 font-medium">신규 추가</div>
                  <div className="text-xl font-extrabold text-emerald-700 dark:text-emerald-300 mt-1">
                    {validationResult.summary.newCount}건
                  </div>
                </div>
                <div className="bg-sky-50 dark:bg-sky-900/20 p-3.5 rounded-xl text-center">
                  <div className="text-xs text-sky-600 dark:text-sky-400 font-medium">업데이트</div>
                  <div className="text-xl font-extrabold text-sky-700 dark:text-sky-300 mt-1">
                    {validationResult.summary.updateCount}건
                  </div>
                </div>
                <div className="bg-neutral-50 dark:bg-neutral-800/60 border border-neutral-200/70 dark:border-neutral-700 p-3.5 rounded-xl text-center">
                  <div className="text-xs text-neutral-500 dark:text-neutral-400 font-medium">변경 없음</div>
                  <div className="text-xl font-extrabold text-neutral-700 dark:text-neutral-300 mt-1">
                    {validationResult.summary.unchangedCount}건
                  </div>
                </div>
                <div className="bg-amber-50 dark:bg-amber-900/20 p-3.5 rounded-xl text-center">
                  <div className="text-xs text-amber-600 dark:text-amber-400 font-medium">서식 연결 필요</div>
                  <div className="text-xl font-extrabold text-amber-700 dark:text-amber-300 mt-1">
                    {validationResult.summary.needsMappingCount}건
                  </div>
                </div>
              </div>

              {/* Import Mode Selection */}
              <div className="space-y-3 pt-2">
                <label className="text-sm font-bold text-neutral-800 dark:text-neutral-200 block">
                  가져오기 실행 모드 선택
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <button
                    type="button"
                    onClick={() => setImportMode('merge')}
                    className={`p-4 rounded-xl border text-left transition-all ${
                      importMode === 'merge'
                        ? 'border-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/30 ring-2 ring-emerald-500/20'
                        : 'border-neutral-200 dark:border-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-800'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-bold text-sm text-neutral-800 dark:text-neutral-200">
                        1. 안전 병합 (권장)
                      </span>
                      {importMode === 'merge' && <Check size={16} className="text-emerald-600" />}
                    </div>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400 [word-break:keep-all]">
                      변경된 동일 ID는 갱신, 신규 항목은 추가, 변경 없는 항목은 저장을 생략하고 엑셀에 없는 기존 체크리스트는 유지합니다.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setImportMode('addOnly')}
                    className={`p-4 rounded-xl border text-left transition-all ${
                      importMode === 'addOnly'
                        ? 'border-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/30 ring-2 ring-emerald-500/20'
                        : 'border-neutral-200 dark:border-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-800'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-bold text-sm text-neutral-800 dark:text-neutral-200">
                        2. 추가만
                      </span>
                      {importMode === 'addOnly' && <Check size={16} className="text-emerald-600" />}
                    </div>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400 [word-break:keep-all]">
                      기존 등록 데이터를 절대 수정하지 않고, 새로운 ID 항목만 추가합니다.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setImportMode('replace')}
                    className={`p-4 rounded-xl border text-left transition-all ${
                      importMode === 'replace'
                        ? 'border-red-500 bg-red-50/50 dark:bg-red-950/30 ring-2 ring-red-500/20'
                        : 'border-neutral-200 dark:border-neutral-800 hover:bg-neutral-50 dark:hover:bg-neutral-800'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-bold text-sm text-red-600 dark:text-red-400">
                        3. 전체 교체
                      </span>
                      {importMode === 'replace' && <ShieldAlert size={16} className="text-red-600" />}
                    </div>
                    <p className="text-xs text-neutral-500 dark:text-neutral-400 [word-break:keep-all]">
                      현재 등록된 요건/제출서류를 모두 삭제하고 엑셀 데이터로 전체 교체합니다.
                    </p>
                  </button>
                </div>

                {/* Merge Mode Array-Replacement Explanation & Item-Loss Warning */}
                {importMode === 'merge' && validationResult.summary.updateCount > 0 && (
                  <div className="bg-sky-50/70 dark:bg-sky-950/20 border border-sky-200 dark:border-sky-800/50 rounded-xl p-3.5 flex items-start gap-2.5 text-xs text-sky-900 dark:text-sky-200">
                    <Info size={16} className="text-sky-600 dark:text-sky-400 shrink-0 mt-0.5" />
                    <p className="[word-break:keep-all] leading-relaxed">
                      안전 병합에서 <strong>업데이트</strong> 대상 체크리스트는 해당 문서의 요건(requirements) 및 제출서류(requiredDocuments) 배열이 엑셀 내용으로 갱신됩니다. 엑셀에 포함되지 않은 다른 체크리스트 문서는 그대로 유지되며, 변경 사항이 없는 체크리스트({validationResult.summary.unchangedCount}건)는 저장을 생략합니다.
                    </p>
                  </div>
                )}

                {hasMergeItemLossRisk && (
                  <div className="bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800/60 rounded-xl p-4 flex items-start gap-3">
                    <AlertTriangle size={20} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <div className="text-xs text-amber-900 dark:text-amber-200 space-y-2">
                      <div className="font-bold text-sm">
                        주의: 기존 요건·서류 항목 제거 또는 서식 연결 해제 감지
                      </div>
                      <p className="[word-break:keep-all] leading-relaxed">
                        업데이트되는 체크리스트 중 기존 대비{' '}
                        {validationResult.summary.totalRemovedReqCount > 0 && (
                          <strong>요건 {validationResult.summary.totalRemovedReqCount}개 제거</strong>
                        )}
                        {validationResult.summary.totalRemovedReqCount > 0 &&
                          (validationResult.summary.totalRemovedDocCount > 0 ||
                            validationResult.summary.totalUnlinkedFormCount > 0) &&
                          ', '}
                        {validationResult.summary.totalRemovedDocCount > 0 && (
                          <strong>제출서류 {validationResult.summary.totalRemovedDocCount}개 제거</strong>
                        )}
                        {validationResult.summary.totalRemovedDocCount > 0 &&
                          validationResult.summary.totalUnlinkedFormCount > 0 &&
                          ', '}
                        {validationResult.summary.totalUnlinkedFormCount > 0 && (
                          <strong>기존 서식 연결 {validationResult.summary.totalUnlinkedFormCount}건 해제</strong>
                        )}
                        가 포함되어 있습니다. 의도한 변경인지 아래 미리보기에서 확인해 주세요.
                      </p>
                      <label className="flex items-center gap-2 cursor-pointer font-bold pt-1 text-amber-800 dark:text-amber-300">
                        <input
                          type="checkbox"
                          checked={mergeLossConfirmed}
                          onChange={(e) => setMergeLossConfirmed(e.target.checked)}
                          className="rounded text-amber-600 focus:ring-amber-500 w-4 h-4"
                        />
                        위 항목 제거 및 서식 연결 변경 내용을 확인하였으며 안전 병합 실행에 동의합니다.
                      </label>
                    </div>
                  </div>
                )}

                {/* Replace Warning Banner */}
                {importMode === 'replace' && (
                  <div className="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 rounded-xl p-4 flex items-start gap-3">
                    <ShieldAlert size={20} className="text-red-600 shrink-0 mt-0.5" />
                    <div className="text-xs text-red-900 dark:text-red-200 space-y-2">
                      <div className="font-bold text-sm">경고: 현재 전체 데이터 삭제 후 교체됩니다!</div>
                      <p>
                        기존의 모든 요건 및 제출서류 설정 데이터가 삭제되고, 이번 엑셀 데이터로 완전히 덮어씌워집니다.
                      </p>
                      <label className="flex items-center gap-2 cursor-pointer font-bold pt-1 text-red-700 dark:text-red-300">
                        <input
                          type="checkbox"
                          checked={replaceConfirmed}
                          onChange={(e) => setReplaceConfirmed(e.target.checked)}
                          className="rounded text-red-600 focus:ring-red-500 w-4 h-4"
                        />
                        위 위험사항을 충분히 숙지하였으며 전체 교체 실행에 동의합니다.
                      </label>
                    </div>
                  </div>
                )}
              </div>

              {/* Preview Item List */}
              <div className="space-y-2">
                <div className="text-xs font-bold text-neutral-500 uppercase tracking-wider">
                  포함된 업무 및 요건 항목 미리보기 ({validationResult.previewItems.length}건)
                </div>
                <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl divide-y divide-neutral-100 dark:divide-neutral-800 max-h-56 overflow-y-auto">
                  {validationResult.previewItems.map((item, idx) => (
                    <div key={idx} className="p-3 flex items-center justify-between gap-3 text-xs hover:bg-neutral-50 dark:hover:bg-neutral-800/40">
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 font-bold text-neutral-800 dark:text-neutral-200">
                          <span className="px-1.5 py-0.5 bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 rounded text-[10px]">
                            {item.category}
                          </span>
                          <span>{item.taskContent}</span>
                          {item.visaCode && (
                            <span className="text-emerald-600 dark:text-emerald-400 font-mono">
                              ({item.visaCode})
                            </span>
                          )}
                        </div>
                        <div className="text-neutral-400 text-[11px] flex flex-wrap gap-3">
                          <span>요건 {item.requirementsCount}개</span>
                          <span>제출서류 {item.documentsCount}개</span>
                          <span>ID: {item.sourceDocumentId}</span>
                          {item.removedReqCount > 0 && (
                            <span className="text-amber-600 dark:text-amber-400 font-semibold">
                              요건 -{item.removedReqCount}
                            </span>
                          )}
                          {item.removedDocCount > 0 && (
                            <span className="text-amber-600 dark:text-amber-400 font-semibold">
                              서류 -{item.removedDocCount}
                            </span>
                          )}
                          {item.unlinkedFormCount > 0 && (
                            <span className="text-rose-600 dark:text-rose-400 font-semibold">
                              서식연결 해제 {item.unlinkedFormCount}건
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {item.status === 'NEW' && (
                          <span className="px-2 py-0.5 bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300 font-bold rounded-full text-[10px]">
                            신규
                          </span>
                        )}
                        {item.status === 'UPDATE' && (
                          <span className="px-2 py-0.5 bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-300 font-bold rounded-full text-[10px]">
                            업데이트
                          </span>
                        )}
                        {item.status === 'UNCHANGED' && (
                          <span className="px-2 py-0.5 bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400 font-bold rounded-full text-[10px]">
                            변경 없음 (생략)
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* Execution Result Screen */}
          {executionResult && (
            <div className="space-y-6 py-4">
              {executionResult.success ? (
                <div className="p-6 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-2xl text-center space-y-3">
                  <CheckCircle2 size={48} className="text-emerald-600 dark:text-emerald-400 mx-auto" />
                  <h3 className="text-xl font-bold text-emerald-900 dark:text-emerald-200">
                    Excel 데이터 저장 완료
                  </h3>
                  <p className="text-sm text-emerald-700 dark:text-emerald-300">
                    {executionResult.message}
                  </p>
                  {refreshState === 'loading' && (
                    <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white/80 dark:bg-neutral-900/70 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                      <RefreshCw size={13} className="animate-spin" />
                      <span>최신 체크리스트 데이터를 화면에 반영하는 중...</span>
                    </div>
                  )}
                  {refreshState === 'success' && (
                    <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-emerald-100/80 dark:bg-emerald-900/40 text-xs font-semibold text-emerald-800 dark:text-emerald-200">
                      <Check size={13} />
                      <span>화면 데이터가 즉시 최신화되었습니다. (재로그인 불필요)</span>
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-6 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-2xl text-center space-y-3">
                  <AlertTriangle size={48} className="text-red-600 dark:text-red-400 mx-auto" />
                  <h3 className="text-xl font-bold text-red-900 dark:text-red-200">
                    Firestore 저장 실패
                  </h3>
                  <p className="text-sm text-red-700 dark:text-red-300 [word-break:keep-all]">
                    {executionResult.message}
                  </p>
                </div>
              )}

              {/* Save Succeeded but Refresh Failed Banner */}
              {executionResult.success && refreshState === 'failed' && (
                <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
                    <AlertTriangle size={18} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <div className="font-bold">
                        Firestore 저장은 완료되었으나 화면 데이터 새로고침에 실패했습니다.
                      </div>
                      <p className="opacity-90 [word-break:keep-all]">
                        데이터를 중복 저장하지 않고 최신 목록만 다시 불러올 수 있습니다.
                        {refreshErrorMessage ? ` (오류: ${refreshErrorMessage})` : ''}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => runPostSaveRefresh(executionResult.message)}
                    className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shrink-0 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <RefreshCw size={13} />
                    <span>새로고침만 다시 시도</span>
                  </button>
                </div>
              )}

              {/* Execution Summary Table */}
              <div className="bg-neutral-50 dark:bg-neutral-800/40 rounded-xl p-4 border border-neutral-200 dark:border-neutral-700 space-y-3">
                <div className="text-xs font-bold text-neutral-500 uppercase tracking-wider">
                  최종 실행 결과 요약 리포트
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-sm">
                  <div className="p-3 bg-white dark:bg-neutral-900 rounded-lg border border-neutral-200 dark:border-neutral-800">
                    <span className="text-xs text-neutral-400 block">읽어온 전체 항목</span>
                    <span className="font-bold text-neutral-800 dark:text-neutral-200">
                      {executionResult.totalReadItems}건
                    </span>
                  </div>
                  <div className="p-3 bg-white dark:bg-neutral-900 rounded-lg border border-neutral-200 dark:border-neutral-800">
                    <span className="text-xs text-emerald-500 block">신규 추가됨</span>
                    <span className="font-bold text-emerald-600">
                      {executionResult.newAddedCount}건
                    </span>
                  </div>
                  <div className="p-3 bg-white dark:bg-neutral-900 rounded-lg border border-neutral-200 dark:border-neutral-800">
                    <span className="text-xs text-sky-500 block">업데이트됨</span>
                    <span className="font-bold text-sky-600">
                      {executionResult.updatedCount}건
                    </span>
                  </div>
                  <div className="p-3 bg-white dark:bg-neutral-900 rounded-lg border border-neutral-200 dark:border-neutral-800">
                    <span className="text-xs text-neutral-400 block">변경 없음 (생략) / 건너뜀</span>
                    <span className="font-bold text-neutral-600 dark:text-neutral-300">
                      {executionResult.unchangedCount}건 / {executionResult.skippedCount}건
                    </span>
                  </div>
                  <div className="p-3 bg-white dark:bg-neutral-900 rounded-lg border border-neutral-200 dark:border-neutral-800">
                    <span className="text-xs text-amber-500 block">서식 연결 필요</span>
                    <span className="font-bold text-amber-600">
                      {executionResult.needsMappingCount}건
                    </span>
                  </div>
                  <div className="p-3 bg-white dark:bg-neutral-900 rounded-lg border border-neutral-200 dark:border-neutral-800">
                    <span className="text-xs text-red-500 block">오류 건수</span>
                    <span className="font-bold text-red-600">
                      {executionResult.errorCount}건
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="p-6 border-t border-neutral-200 dark:border-neutral-800 flex items-center justify-between bg-neutral-50 dark:bg-neutral-900">
          <button
            onClick={resetModal}
            className="px-5 py-2.5 text-sm font-semibold text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-800 rounded-xl transition-colors"
          >
            {executionResult ? '닫기' : '취소'}
          </button>

          {!executionResult && (
            <button
              onClick={handleExecuteImport}
              disabled={
                !validationResult ||
                !validationResult.isValid ||
                isExecuting ||
                (importMode === 'replace' && !replaceConfirmed) ||
                (hasMergeItemLossRisk && !mergeLossConfirmed)
              }
              className="px-6 py-2.5 bg-emerald-600 text-white font-bold text-sm rounded-xl hover:bg-emerald-700 disabled:opacity-40 disabled:cursor-not-allowed transition-all shadow-md shadow-emerald-200 dark:shadow-none flex items-center gap-2"
            >
              {isExecuting ? (
                <>
                  <RefreshCw size={16} className="animate-spin" />
                  Firestore 저장 실행 중...
                </>
              ) : (
                <>
                  가져오기 실행
                  <ArrowRight size={16} />
                </>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
