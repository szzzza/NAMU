import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Calculator,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileSpreadsheet,
  FolderInput,
  Loader2,
  Power,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  PointsCalculatorItem,
  PointsCalculatorV2,
  PointsSectionV2,
  UserProfile,
} from '../types';
import { DEFAULT_POINTS_CALCULATORS } from '../data/defaultPointsCalculators';
import {
  PointsExcelImportResult,
  convertLegacyCalculatorsToV2,
  exportPointsCalculatorsToExcel,
  parsePointsExcelFile,
} from '../services/pointsExcelService';
import {
  deletePointsCalculator,
  fetchPointsCalculators,
  savePointsCalculatorsWithBackup,
  togglePointsCalculatorEnabled,
} from '../services/pointsCalculatorService';
import { useData } from '../contexts/DataContext';

interface AdminPointsCalculatorSettingsProps {
  profile?: UserProfile;
  onCalculatorsLoaded?: (calcs: PointsCalculatorV2[]) => void;
  addToast?: (toast: {
    id?: string;
    type?: 'success' | 'error' | 'info' | 'warning';
    message: string;
  }) => void;
}

const SUPER_ADMIN_EMAILS = ['sangyeon.kor@gmail.com', 'mp.sangyeon@gmail.com'];

function formatDateTimeShort(iso?: string): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(
    d.getDate()
  ).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(
    d.getMinutes()
  ).padStart(2, '0')}`;
}

function getCalculatorStats(calc: PointsCalculatorV2) {
  let itemCount = 0;
  let estimatedCount = 0;
  let unverifiedCount = 0;
  for (const sec of calc.sections || []) {
    for (const it of sec.items || []) {
      itemCount++;
      if (it.status === '추정') estimatedCount++;
      if (it.status === '미확인') unverifiedCount++;
    }
  }
  return {
    sectionCount: (calc.sections || []).length,
    itemCount,
    ruleCount: (calc.rules || []).length,
    estimatedCount,
    unverifiedCount,
  };
}

function flattenSectionsHierarchically(
  sections: PointsSectionV2[]
): Array<{ section: PointsSectionV2; depth: number }> {
  const sorted = [...(sections || [])].sort((a, b) => a.order - b.order);
  const childrenMap = new Map<string, PointsSectionV2[]>();
  for (const s of sorted) {
    const key = (s.parentId || '').trim();
    const list = childrenMap.get(key) || [];
    list.push(s);
    childrenMap.set(key, list);
  }
  const out: Array<{ section: PointsSectionV2; depth: number }> = [];
  const visited = new Set<string>();
  const walk = (parentId: string, depth: number) => {
    const children = childrenMap.get(parentId) || [];
    for (const child of children) {
      if (visited.has(child.id)) continue;
      visited.add(child.id);
      out.push({ section: child, depth });
      walk(child.id, depth + 1);
    }
  };
  walk('', 0);
  // Any orphan sections just in case
  for (const s of sorted) {
    if (!visited.has(s.id)) {
      out.push({ section: s, depth: 0 });
    }
  }
  return out;
}

function loadLegacyPreviewFromStorage(): PointsCalculatorV2[] {
  try {
    const raw = localStorage.getItem('points_calculators');
    if (raw) {
      const parsed = JSON.parse(raw) as PointsCalculatorItem[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        const enriched = parsed.map((p) => {
          if (!p.categories || p.categories.length === 0) {
            const def = DEFAULT_POINTS_CALCULATORS.find(
              (d) => d.id === p.id || d.visaCode === p.visaCode
            );
            if (def?.categories) return { ...p, categories: def.categories };
          }
          return p;
        });
        return convertLegacyCalculatorsToV2(enriched);
      }
    }
  } catch (e) {
    console.warn('Failed to read legacy points_calculators from localStorage:', e);
  }
  return convertLegacyCalculatorsToV2(DEFAULT_POINTS_CALCULATORS);
}

export const AdminPointsCalculatorSettings: React.FC<
  AdminPointsCalculatorSettingsProps
> = ({ profile, onCalculatorsLoaded, addToast }) => {
  const { visaTypes = [] } = useData();
  const canManage = useMemo(() => {
    const email = (profile?.email || '').toLowerCase();
    return (
      profile?.role === 'admin' ||
      profile?.role === 'manager' ||
      SUPER_ADMIN_EMAILS.includes(email)
    );
  }, [profile]);

  const [calculators, setCalculators] = useState<PointsCalculatorV2[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});
  const [selectedExportIds, setSelectedExportIds] = useState<Record<string, boolean>>({});
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PointsCalculatorV2 | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  // Legacy preview when Firestore collection is empty (screen-only, never auto-saved)
  const legacyPreview = useMemo(() => {
    if (calculators.length > 0) return [];
    return loadLegacyPreviewFromStorage();
  }, [calculators.length]);
  const [isMigratingLegacy, setIsMigratingLegacy] = useState(false);

  // Excel import state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importFileName, setImportFileName] = useState<string>('');
  const [importResult, setImportResult] = useState<PointsExcelImportResult | null>(null);
  const [isParsingExcel, setIsParsingExcel] = useState(false);
  const [isSavingImport, setIsSavingImport] = useState(false);

  const notify = (
    message: string,
    type: 'success' | 'error' | 'info' | 'warning' = 'info'
  ) => {
    addToast?.({ id: String(Date.now()), message, type });
  };

  const reloadCalculators = async () => {
    setLoading(true);
    try {
      const list = await fetchPointsCalculators();
      setCalculators(list);
      onCalculatorsLoaded?.(list);
    } catch (err: any) {
      notify(err?.message || '점수제 계산기 목록을 불러오지 못했습니다.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    reloadCalculators();
  }, []);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleToggleEnabled = async (calc: PointsCalculatorV2) => {
    if (!canManage) return;
    setTogglingId(calc.id);
    try {
      const nextEnabled = !calc.enabled;
      await togglePointsCalculatorEnabled(calc.id, nextEnabled, profile?.email);
      const updated = calculators.map((c) =>
        c.id === calc.id
          ? {
              ...c,
              enabled: nextEnabled,
              updatedAt: new Date().toISOString(),
              updatedBy: profile?.email || '',
            }
          : c
      );
      setCalculators(updated);
      onCalculatorsLoaded?.(updated);
      notify(
        `'${calc.title}' 계산기가 ${nextEnabled ? '사용' : '미사용'}으로 변경되었습니다.`,
        'success'
      );
    } catch (err: any) {
      notify(err?.message || '사용 여부 변경에 실패했습니다.', 'error');
    } finally {
      setTogglingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!canManage || !deleteTarget) return;
    setIsDeleting(true);
    try {
      await deletePointsCalculator(deleteTarget.id);
      const updated = calculators.filter((c) => c.id !== deleteTarget.id);
      setCalculators(updated);
      onCalculatorsLoaded?.(updated);
      notify(`'${deleteTarget.title}' 계산기가 삭제되었습니다.`, 'success');
      setDeleteTarget(null);
    } catch (err: any) {
      notify(err?.message || '계산기 삭제에 실패했습니다.', 'error');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleMigrateLegacy = async () => {
    if (!canManage || calculators.length > 0 || legacyPreview.length === 0) return;
    setIsMigratingLegacy(true);
    try {
      await savePointsCalculatorsWithBackup(legacyPreview, [], profile?.email);
      notify(`기존 계산기 ${legacyPreview.length}개를 Firestore로 옮겼습니다.`, 'success');
      await reloadCalculators();
    } catch (err: any) {
      notify(err?.message || '기존 계산기 옮기기에 실패했습니다.', 'error');
    } finally {
      setIsMigratingLegacy(false);
    }
  };

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setIsParsingExcel(true);
    setImportFileName(file.name);
    try {
      const validVisaCodes = visaTypes.map((v) => v.code).filter(Boolean);
      const result = await parsePointsExcelFile(file, calculators, validVisaCodes);
      setImportResult(result);
    } catch (err: any) {
      notify(err?.message || '엑셀 파일을 읽는 중 오류가 발생했습니다.', 'error');
    } finally {
      setIsParsingExcel(false);
    }
  };

  const handleSaveImport = async () => {
    if (!canManage || !importResult || importResult.hasErrors) return;
    setIsSavingImport(true);
    try {
      const { savedCount, backupId } = await savePointsCalculatorsWithBackup(
        importResult.calculators,
        calculators,
        profile?.email
      );
      setImportResult(null);
      setImportFileName('');
      await reloadCalculators();
      notify(
        backupId
          ? `계산기 ${savedCount}개를 저장했습니다. (기존 데이터 백업: ${backupId})`
          : `계산기 ${savedCount}개를 저장했습니다.`,
        'success'
      );
    } catch (err: any) {
      notify(err?.message || '엑셀 가져오기 저장에 실패했습니다.', 'error');
    } finally {
      setIsSavingImport(false);
    }
  };

  const handleExportExcel = () => {
    const chosen = calculators.filter((c) => selectedExportIds[c.id]);
    const targets = chosen.length > 0 ? chosen : calculators;
    if (targets.length === 0) {
      notify('내보낼 저장된 계산기가 없습니다.', 'warning');
      return;
    }
    try {
      exportPointsCalculatorsToExcel(targets);
      notify(
        chosen.length > 0
          ? `선택한 계산기 ${targets.length}개를 엑셀로 내보냈습니다.`
          : `전체 계산기 ${targets.length}개를 엑셀로 내보냈습니다.`,
        'success'
      );
    } catch (err: any) {
      notify(err?.message || '엑셀 내보내기에 실패했습니다.', 'error');
    }
  };

  const selectedCount = Object.values(selectedExportIds).filter(Boolean).length;

  const renderReadOnlyDetails = (calc: PointsCalculatorV2) => {
    const flatSections = flattenSectionsHierarchically(calc.sections || []);
    const sectionNameById = new Map<string, string>();
    (calc.sections || []).forEach((s) => sectionNameById.set(s.id, s.name));

    return (
      <div className="p-5 space-y-5 bg-white dark:bg-neutral-900 border-t border-neutral-200/80 dark:border-neutral-800 text-xs">
        {/* Basic Metadata */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 p-3.5 rounded-xl bg-neutral-50 dark:bg-neutral-800/40 border border-neutral-200/70 dark:border-neutral-700/70">
          <div>
            <span className="text-[11px] font-bold text-neutral-400 block">적용업무</span>
            <span className="font-semibold text-neutral-800 dark:text-neutral-200">
              {calc.taskScope || '-'}
            </span>
          </div>
          <div>
            <span className="text-[11px] font-bold text-neutral-400 block">만점 / 통과기준요약</span>
            <span className="font-semibold text-neutral-800 dark:text-neutral-200">
              {calc.maxScore !== null ? `${calc.maxScore}점` : '만점 미지정'}
              {calc.passSummary ? ` · ${calc.passSummary}` : ''}
            </span>
          </div>
          <div>
            <span className="text-[11px] font-bold text-neutral-400 block">근거</span>
            <span className="font-semibold text-neutral-800 dark:text-neutral-200">
              {calc.source || '-'}
            </span>
          </div>
          {calc.notice && (
            <div className="md:col-span-3 pt-2 border-t border-neutral-200/60 dark:border-neutral-700/60">
              <span className="text-[11px] font-bold text-neutral-400 block">안내문</span>
              <p className="text-neutral-700 dark:text-neutral-300 whitespace-pre-wrap mt-0.5">
                {calc.notice}
              </p>
            </div>
          )}
        </div>

        {/* Sections & Items Table */}
        <div className="space-y-2">
          <h4 className="font-bold text-neutral-800 dark:text-neutral-200">
            구역 및 항목 ({calc.sections.length}개 묶음)
          </h4>
          <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="bg-neutral-50 dark:bg-neutral-800/70 text-neutral-500 dark:text-neutral-400 border-b border-neutral-200 dark:border-neutral-700">
                <tr>
                  <th className="px-3 py-2 font-bold">묶음 / 항목</th>
                  <th className="px-3 py-2 font-bold">종류 · 방식</th>
                  <th className="px-3 py-2 font-bold text-right">점수 / 상한</th>
                  <th className="px-3 py-2 font-bold">확인상태</th>
                  <th className="px-3 py-2 font-bold">비고 / 근거</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                {flatSections.map(({ section, depth }) => (
                  <React.Fragment key={section.id}>
                    <tr className="bg-neutral-50/80 dark:bg-neutral-800/40 font-semibold">
                      <td
                        className="px-3 py-2 text-neutral-900 dark:text-white"
                        style={{ paddingLeft: `${12 + depth * 18}px` }}
                      >
                        {depth > 0 && <span className="text-neutral-400 mr-1">└</span>}
                        {section.name}{' '}
                        <span className="text-[10px] font-mono text-neutral-400">
                          ({section.id})
                        </span>
                      </td>
                      <td className="px-3 py-2 text-neutral-600 dark:text-neutral-300 whitespace-nowrap">
                        {section.kind} · {section.selectMode}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-neutral-700 dark:text-neutral-200 whitespace-nowrap">
                        {section.cap !== null ? `상한 ${section.cap}점` : '-'}
                      </td>
                      <td className="px-3 py-2 text-neutral-400">-</td>
                      <td className="px-3 py-2 text-neutral-500 dark:text-neutral-400">
                        {[section.description, section.source].filter(Boolean).join(' / ') || '-'}
                      </td>
                    </tr>
                    {(section.items || []).map((item) => (
                      <tr key={item.id} className="hover:bg-neutral-50/50 dark:hover:bg-neutral-800/20">
                        <td
                          className="px-3 py-1.5 text-neutral-700 dark:text-neutral-200"
                          style={{ paddingLeft: `${28 + depth * 18}px` }}
                        >
                          {item.name}
                          {item.maxCount ? (
                            <span className="ml-1 text-[10px] text-neutral-400">
                              (최대 {item.maxCount}건)
                            </span>
                          ) : null}
                        </td>
                        <td className="px-3 py-1.5 text-[11px] font-mono text-neutral-400">
                          {item.id}
                        </td>
                        <td
                          className={`px-3 py-1.5 text-right font-mono font-bold whitespace-nowrap ${
                            item.points === null
                              ? 'text-neutral-400'
                              : item.points < 0
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-blue-600 dark:text-blue-400'
                          }`}
                        >
                          {item.points === null
                            ? '미확인'
                            : `${item.points > 0 ? '+' : ''}${item.points}점`}
                        </td>
                        <td className="px-3 py-1.5 whitespace-nowrap">
                          <span
                            title={item.statusReason || ''}
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                              item.status === '확정'
                                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                                : item.status === '추정'
                                ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                                : 'bg-neutral-200 text-neutral-600 dark:bg-neutral-700 dark:text-neutral-300'
                            }`}
                          >
                            {item.status}
                          </span>
                        </td>
                        <td className="px-3 py-1.5 text-[11px] text-neutral-500 dark:text-neutral-400">
                          {[item.note, item.statusReason, item.source].filter(Boolean).join(' · ') ||
                            '-'}
                        </td>
                      </tr>
                    ))}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Rules Table */}
        <div className="space-y-2">
          <h4 className="font-bold text-neutral-800 dark:text-neutral-200">
            통과조건 ({calc.rules.length}개)
          </h4>
          {calc.rules.length === 0 ? (
            <div className="text-neutral-400">등록된 통과조건이 없습니다.</div>
          ) : (
            <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-neutral-50 dark:bg-neutral-800/70 text-neutral-500 dark:text-neutral-400 border-b border-neutral-200 dark:border-neutral-700">
                  <tr>
                    <th className="px-3 py-2 font-bold">조건ID</th>
                    <th className="px-3 py-2 font-bold">종류</th>
                    <th className="px-3 py-2 font-bold">대상묶음</th>
                    <th className="px-3 py-2 font-bold text-right">기준값</th>
                    <th className="px-3 py-2 font-bold">적용조건 / 택일·분기</th>
                    <th className="px-3 py-2 font-bold">설명 / 근거</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                  {calc.rules.map((r) => (
                    <tr key={r.id}>
                      <td className="px-3 py-1.5 font-mono text-neutral-500">{r.id}</td>
                      <td className="px-3 py-1.5 font-semibold text-neutral-800 dark:text-neutral-200">
                        {r.kind}
                      </td>
                      <td className="px-3 py-1.5 text-neutral-700 dark:text-neutral-300">
                        {r.targetSectionId
                          ? `${sectionNameById.get(r.targetSectionId) || r.targetSectionId} (${r.targetSectionId})`
                          : '총점'}
                      </td>
                      <td className="px-3 py-1.5 text-right font-mono font-bold text-blue-600 dark:text-blue-400">
                        {r.value}
                      </td>
                      <td className="px-3 py-1.5 text-neutral-600 dark:text-neutral-300">
                        {[
                          r.when,
                          r.orGroup ? `택일:${r.orGroup}${r.branch ? `/${r.branch}` : ''}` : '',
                        ]
                          .filter(Boolean)
                          .join(' · ') || '항상'}
                      </td>
                      <td className="px-3 py-1.5 text-neutral-500 dark:text-neutral-400">
                        {[r.description, r.source].filter(Boolean).join(' · ') || '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Switches Table */}
        {calc.switches && calc.switches.length > 0 && (
          <div className="space-y-2">
            <h4 className="font-bold text-neutral-800 dark:text-neutral-200">
              스위치 ({calc.switches.length}개)
            </h4>
            <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-neutral-50 dark:bg-neutral-800/70 text-neutral-500 dark:text-neutral-400 border-b border-neutral-200 dark:border-neutral-700">
                  <tr>
                    <th className="px-3 py-2 font-bold">스위치ID</th>
                    <th className="px-3 py-2 font-bold">이름</th>
                    <th className="px-3 py-2 font-bold">설명 / 근거</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                  {calc.switches.map((sw) => (
                    <tr key={sw.id}>
                      <td className="px-3 py-1.5 font-mono text-neutral-500">{sw.id}</td>
                      <td className="px-3 py-1.5 font-semibold text-neutral-800 dark:text-neutral-200">
                        {sw.name}
                      </td>
                      <td className="px-3 py-1.5 text-neutral-500 dark:text-neutral-400">
                        {[sw.description, sw.source].filter(Boolean).join(' · ') || '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Periods Table */}
        {calc.periods && calc.periods.length > 0 && (
          <div className="space-y-2">
            <h4 className="font-bold text-neutral-800 dark:text-neutral-200">
              체류기간 ({calc.periods.length}개)
            </h4>
            <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-neutral-50 dark:bg-neutral-800/70 text-neutral-500 dark:text-neutral-400 border-b border-neutral-200 dark:border-neutral-700">
                  <tr>
                    <th className="px-3 py-2 font-bold">순서</th>
                    <th className="px-3 py-2 font-bold">단계</th>
                    <th className="px-3 py-2 font-bold">조건</th>
                    <th className="px-3 py-2 font-bold">허가기간</th>
                    <th className="px-3 py-2 font-bold">비고 / 근거</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                  {calc.periods.map((p, idx) => (
                    <tr key={`${p.order}_${idx}`}>
                      <td className="px-3 py-1.5 font-mono text-neutral-500">{p.order}</td>
                      <td className="px-3 py-1.5 font-semibold text-neutral-800 dark:text-neutral-200">
                        {p.stage || '-'}
                      </td>
                      <td className="px-3 py-1.5 text-neutral-600 dark:text-neutral-300">
                        {[
                          p.when,
                          p.minTotal !== null || p.maxTotal !== null
                            ? `총점 ${p.minTotal ?? ''}~${p.maxTotal ?? ''}`
                            : '',
                          p.orSectionId
                            ? `또는 ${sectionNameById.get(p.orSectionId) || p.orSectionId} ≥ ${p.orSectionMin ?? ''}`
                            : '',
                        ]
                          .filter(Boolean)
                          .join(' · ') || '기본'}
                      </td>
                      <td className="px-3 py-1.5 font-bold text-indigo-700 dark:text-indigo-300">
                        {p.period}
                      </td>
                      <td className="px-3 py-1.5 text-neutral-500 dark:text-neutral-400">
                        {[p.note, p.source].filter(Boolean).join(' · ') || '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* Prereqs Table */}
        {calc.prereqs && calc.prereqs.length > 0 && (
          <div className="space-y-2">
            <h4 className="font-bold text-neutral-800 dark:text-neutral-200">
              기본요건 · 제외대상 · 점수제면제 ({calc.prereqs.length}개)
            </h4>
            <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-neutral-50 dark:bg-neutral-800/70 text-neutral-500 dark:text-neutral-400 border-b border-neutral-200 dark:border-neutral-700">
                  <tr>
                    <th className="px-3 py-2 font-bold">구분</th>
                    <th className="px-3 py-2 font-bold">내용</th>
                    <th className="px-3 py-2 font-bold">근거</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                  {calc.prereqs.map((pr) => (
                    <tr key={pr.id}>
                      <td className="px-3 py-1.5 font-semibold whitespace-nowrap text-neutral-700 dark:text-neutral-200">
                        {pr.kind}
                      </td>
                      <td className="px-3 py-1.5 text-neutral-700 dark:text-neutral-300">
                        {pr.text}
                      </td>
                      <td className="px-3 py-1.5 text-neutral-500 dark:text-neutral-400">
                        {pr.source || '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Hidden Excel File Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".xlsx,.xls"
        onChange={handleFileSelected}
        className="hidden"
      />

      {/* Header Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-neutral-200 dark:border-neutral-800">
        <div>
          <h3 className="text-lg font-bold text-neutral-900 dark:text-white flex items-center gap-2">
            <Calculator className="text-blue-600 dark:text-blue-400" size={20} />
            비자 점수제 계산기 관리 (Firestore · 엑셀 기반)
          </h3>
          <p className="text-xs sm:text-sm text-neutral-500 dark:text-neutral-400 mt-1">
            엑셀 가져오기/내보내기로 점수제 계산기를 관리합니다. 저장된 계산기는 모든 직원과 실시간 공유됩니다.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!loading && calculators.length === 0 && canManage && (
            <button
              type="button"
              disabled={isMigratingLegacy || legacyPreview.length === 0}
              onClick={handleMigrateLegacy}
              className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-amber-800 dark:text-amber-200 bg-amber-100 dark:bg-amber-900/40 hover:bg-amber-200 dark:hover:bg-amber-900/60 rounded-xl transition-colors disabled:opacity-50 cursor-pointer"
            >
              {isMigratingLegacy ? (
                <Loader2 size={14} className="animate-spin" />
              ) : (
                <FolderInput size={14} />
              )}
              기존 계산기 옮기기
            </button>
          )}

          <button
            type="button"
            disabled={loading || calculators.length === 0}
            onClick={handleExportExcel}
            title={selectedCount > 0 ? `엑셀 내보내기 (${selectedCount}개)` : '엑셀 내보내기'}
            aria-label={selectedCount > 0 ? `엑셀 내보내기 (${selectedCount}개)` : '엑셀 내보내기'}
            className="flex items-center justify-center p-2.5 bg-emerald-50 text-emerald-500 dark:bg-emerald-900/20 dark:text-emerald-400 rounded-xl hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shrink-0"
          >
            <Download size={20} />
          </button>

          {canManage && (
            <button
              type="button"
              disabled={isParsingExcel}
              onClick={() => fileInputRef.current?.click()}
              title="엑셀 가져오기"
              aria-label="엑셀 가져오기"
              className="flex items-center justify-center p-2.5 bg-emerald-50 text-emerald-500 dark:bg-emerald-900/20 dark:text-emerald-400 rounded-xl hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition-colors disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shrink-0"
            >
              {isParsingExcel ? (
                <Loader2 size={20} className="animate-spin" />
              ) : (
                <Upload size={20} />
              )}
            </button>
          )}
        </div>
      </div>

      {/* Loading */}
      {loading && (
        <div className="py-12 flex items-center justify-center gap-2 text-neutral-500 text-sm">
          <Loader2 size={18} className="animate-spin text-blue-600" />
          <span>Firestore에서 점수제 계산기를 불러오는 중...</span>
        </div>
      )}

      {/* Empty State + Legacy Preview (Screen Only) */}
      {!loading && calculators.length === 0 && (
        <div className="space-y-4">
          <div className="p-5 rounded-2xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <AlertTriangle size={20} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="text-sm font-bold text-amber-900 dark:text-amber-200">
                  저장된 계산기가 없습니다. 엑셀 가져오기로 등록하세요
                </div>
                <p className="text-xs text-amber-800/80 dark:text-amber-300/80">
                  아래는 기존 앱 기본값(또는 브라우저 저장분)을 V2 형식으로 변환한{' '}
                  <strong>화면 미리보기</strong>입니다. 아직 Firestore에 저장되지 않았으며, 필요 시 상단의 &lsquo;기존 계산기 옮기기&rsquo; 버튼을 눌러 저장할 수 있습니다.
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-3 opacity-90">
            {legacyPreview.map((calc) => {
              const stats = getCalculatorStats(calc);
              const isExpanded = !!expandedIds[`preview_${calc.id}`];
              return (
                <div
                  key={calc.id}
                  className="border border-dashed border-amber-300 dark:border-amber-800 rounded-2xl overflow-hidden bg-white dark:bg-neutral-900"
                >
                  <button
                    type="button"
                    onClick={() => toggleExpand(`preview_${calc.id}`)}
                    className="w-full flex items-center justify-between p-4 bg-amber-50/40 dark:bg-amber-950/15 text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <span className="px-2 py-0.5 text-[11px] font-bold rounded bg-amber-200/80 text-amber-900 dark:bg-amber-900/50 dark:text-amber-200">
                        미저장 미리보기
                      </span>
                      <span className="px-2 py-0.5 text-xs font-bold bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300 rounded-md">
                        {calc.visaCode}
                      </span>
                      <span className="font-bold text-neutral-900 dark:text-white text-sm sm:text-base">
                        {calc.title}
                      </span>
                      <span className="text-xs text-neutral-500">
                        묶음 {stats.sectionCount} · 항목 {stats.itemCount} · 추정 {stats.estimatedCount}
                      </span>
                    </div>
                    {isExpanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                  </button>
                  {isExpanded && renderReadOnlyDetails(calc)}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Saved Calculators List */}
      {!loading && calculators.length > 0 && (
        <div className="space-y-3">
          {calculators.map((calc) => {
            const stats = getCalculatorStats(calc);
            const isExpanded = !!expandedIds[calc.id];
            const isCheckedForExport = !!selectedExportIds[calc.id];

            return (
              <div
                key={calc.id}
                className={`border rounded-2xl overflow-hidden bg-white dark:bg-neutral-900 shadow-sm transition-all ${
                  calc.enabled
                    ? 'border-neutral-200 dark:border-neutral-800'
                    : 'border-neutral-200/70 dark:border-neutral-800/70 opacity-75'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3 p-4 bg-neutral-50/80 dark:bg-neutral-800/50">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <input
                      type="checkbox"
                      checked={isCheckedForExport}
                      onChange={(e) =>
                        setSelectedExportIds((prev) => ({
                          ...prev,
                          [calc.id]: e.target.checked,
                        }))
                      }
                      aria-label={`${calc.title} 내보내기 선택`}
                      className="w-4 h-4 rounded border-neutral-300 dark:border-neutral-600 text-blue-600 shrink-0 cursor-pointer"
                    />
                    <button
                      type="button"
                      onClick={() => toggleExpand(calc.id)}
                      className="flex flex-wrap items-center gap-2 text-left min-w-0 flex-1 cursor-pointer"
                    >
                      <span className="px-2.5 py-0.5 text-xs font-extrabold bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300 rounded-md shrink-0">
                        {calc.visaCode}
                      </span>
                      <span className="font-extrabold text-neutral-900 dark:text-white text-sm sm:text-base">
                        {calc.title}
                      </span>
                      {!calc.enabled && (
                        <span className="px-2 py-0.5 text-[11px] font-bold bg-neutral-200 text-neutral-600 dark:bg-neutral-700 dark:text-neutral-300 rounded-md">
                          미사용
                        </span>
                      )}
                      <span className="text-xs text-neutral-500 dark:text-neutral-400">
                        묶음 {stats.sectionCount} · 항목 {stats.itemCount} · 조건 {stats.ruleCount}
                      </span>
                      {stats.estimatedCount > 0 && (
                        <span className="px-1.5 py-0.5 text-[11px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 rounded">
                          추정 {stats.estimatedCount}
                        </span>
                      )}
                      {stats.unverifiedCount > 0 && (
                        <span className="px-1.5 py-0.5 text-[11px] font-bold bg-neutral-200 text-neutral-700 dark:bg-neutral-700 dark:text-neutral-300 rounded">
                          미확인 {stats.unverifiedCount}
                        </span>
                      )}
                    </button>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <div className="hidden md:block text-right text-[11px] text-neutral-400 mr-1">
                      <div>{formatDateTimeShort(calc.updatedAt)}</div>
                      {calc.updatedBy && <div className="truncate max-w-[160px]">{calc.updatedBy}</div>}
                    </div>

                    {canManage && (
                      <>
                        <button
                          type="button"
                          disabled={togglingId === calc.id}
                          onClick={() => handleToggleEnabled(calc)}
                          className={`flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                            calc.enabled
                              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300 hover:bg-emerald-200 dark:hover:bg-emerald-900/60'
                              : 'bg-neutral-200 text-neutral-600 dark:bg-neutral-700 dark:text-neutral-300 hover:bg-neutral-300 dark:hover:bg-neutral-600'
                          }`}
                          title={calc.enabled ? '계산 화면 표시 중 (클릭하여 끄기)' : '계산 화면 숨김 (클릭하여 켜기)'}
                        >
                          {togglingId === calc.id ? (
                            <Loader2 size={13} className="animate-spin" />
                          ) : (
                            <Power size={13} />
                          )}
                          <span>{calc.enabled ? '사용' : '꺼짐'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setDeleteTarget(calc)}
                          className="p-1.5 text-neutral-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-lg transition-colors cursor-pointer"
                          title="계산기 삭제"
                        >
                          <Trash2 size={15} />
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => toggleExpand(calc.id)}
                      className="p-1.5 text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 cursor-pointer"
                      aria-label="상세 펼치기"
                    >
                      {isExpanded ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                    </button>
                  </div>
                </div>

                {isExpanded && renderReadOnlyDetails(calc)}
              </div>
            );
          })}
        </div>
      )}

      {/* Excel Import Preview Modal */}
      {importResult && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-neutral-900 rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
            {/* Modal Header */}
            <div className="p-5 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-3 bg-neutral-50/70 dark:bg-neutral-800/40">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-blue-100 dark:bg-blue-900/40 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                  <FileSpreadsheet size={20} />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-neutral-900 dark:text-white truncate">
                    점수제 계산기 엑셀 가져오기 미리보기
                  </h3>
                  <p className="text-xs text-neutral-500 dark:text-neutral-400 truncate">
                    파일: {importFileName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setImportResult(null)}
                className="p-2 rounded-xl text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 overflow-y-auto flex-1 space-y-4">
              {/* Summary Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 rounded-xl bg-neutral-50 dark:bg-neutral-800/50 border border-neutral-200 dark:border-neutral-700">
                  <div className="text-[11px] font-bold text-neutral-400">계산기 수</div>
                  <div className="text-lg font-extrabold font-mono text-neutral-900 dark:text-white mt-0.5">
                    {importResult.previews.length}개
                  </div>
                </div>
                <div
                  className={`p-3 rounded-xl border ${
                    importResult.hasErrors
                      ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800'
                      : 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800'
                  }`}
                >
                  <div className="text-[11px] font-bold text-neutral-500">검사 오류</div>
                  <div
                    className={`text-lg font-extrabold font-mono mt-0.5 ${
                      importResult.hasErrors
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {importResult.errors.length}건
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-800">
                  <div className="text-[11px] font-bold text-amber-700 dark:text-amber-300">
                    추정 항목
                  </div>
                  <div className="text-lg font-extrabold font-mono text-amber-800 dark:text-amber-200 mt-0.5">
                    {importResult.totalEstimatedCount}개
                  </div>
                </div>
                <div className="p-3 rounded-xl bg-neutral-100/80 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700">
                  <div className="text-[11px] font-bold text-neutral-500">미확인 항목</div>
                  <div className="text-lg font-extrabold font-mono text-neutral-800 dark:text-neutral-200 mt-0.5">
                    {importResult.totalUnverifiedCount}개
                  </div>
                </div>
              </div>

              {/* Errors */}
              {importResult.errors.length > 0 && (
                <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 space-y-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-rose-700 dark:text-rose-300">
                    <AlertCircle size={15} />
                    <span>오류가 있어 저장할 수 없습니다 ({importResult.errors.length}건)</span>
                  </div>
                  <ul className="max-h-40 overflow-y-auto space-y-1 text-xs text-rose-700 dark:text-rose-300">
                    {importResult.errors.map((err, idx) => (
                      <li key={idx}>
                        · {err.sheet ? `[${err.sheet}${err.row ? ` ${err.row}행` : ''}] ` : ''}
                        {err.message}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Warnings */}
              {importResult.warnings.length > 0 && (
                <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/25 border border-amber-200 dark:border-amber-800 space-y-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-amber-800 dark:text-amber-300">
                    <AlertTriangle size={15} />
                    <span>경고 ({importResult.warnings.length}건 · 저장 가능)</span>
                  </div>
                  <ul className="max-h-32 overflow-y-auto space-y-1 text-xs text-amber-800 dark:text-amber-200">
                    {importResult.warnings.map((w, idx) => (
                      <li key={idx}>
                        · {w.sheet ? `[${w.sheet}${w.row ? ` ${w.row}행` : ''}] ` : ''}
                        {w.message}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Per-Calculator Diff Table */}
              {importResult.previews.length > 0 && (
                <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-neutral-50 dark:bg-neutral-800 text-neutral-500 dark:text-neutral-400 border-b border-neutral-200 dark:border-neutral-700">
                      <tr>
                        <th className="px-3 py-2.5 font-bold">상태</th>
                        <th className="px-3 py-2.5 font-bold">계산기ID / 체류자격</th>
                        <th className="px-3 py-2.5 font-bold">계산기이름</th>
                        <th className="px-3 py-2.5 font-bold text-right">묶음/항목/조건</th>
                        <th className="px-3 py-2.5 font-bold text-right">추정/미확인</th>
                        <th className="px-3 py-2.5 font-bold text-center">사용</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                      {importResult.previews.map((p) => (
                        <tr key={p.calculator.id}>
                          <td className="px-3 py-2 whitespace-nowrap">
                            {p.diffStatus === 'new' && (
                              <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300">
                                신규
                              </span>
                            )}
                            {p.diffStatus === 'changed' && (
                              <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                                변경
                              </span>
                            )}
                            {p.diffStatus === 'unchanged' && (
                              <span className="px-2 py-0.5 rounded-md text-[11px] font-bold bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400">
                                변경 없음
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap">
                            <span className="font-mono text-neutral-500 mr-1.5">
                              {p.calculator.id}
                            </span>
                            <span className="font-bold text-blue-700 dark:text-blue-300">
                              {p.calculator.visaCode}
                            </span>
                          </td>
                          <td className="px-3 py-2 font-semibold text-neutral-900 dark:text-white">
                            {p.calculator.title}
                          </td>
                          <td className="px-3 py-2 text-right font-mono text-neutral-700 dark:text-neutral-300 whitespace-nowrap">
                            {p.sectionCount} / {p.itemCount} / {p.ruleCount}
                          </td>
                          <td className="px-3 py-2 text-right font-mono whitespace-nowrap">
                            <span className={p.estimatedCount > 0 ? 'text-amber-700 dark:text-amber-300 font-bold' : 'text-neutral-400'}>
                              {p.estimatedCount}
                            </span>
                            {' / '}
                            <span className={p.unverifiedCount > 0 ? 'text-neutral-700 dark:text-neutral-200 font-bold' : 'text-neutral-400'}>
                              {p.unverifiedCount}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-center font-bold">
                            {p.calculator.enabled ? (
                              <span className="text-emerald-600">Y</span>
                            ) : (
                              <span className="text-neutral-400">N</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="p-4 border-t border-neutral-200 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-800/40 flex flex-wrap items-center justify-between gap-3">
              <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                파일에 포함된 계산기만 덮어쓰며(덮어쓰기 전 자동 백업), 파일에 없는 기존 계산기는 삭제하지 않습니다.
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setImportResult(null)}
                  className="px-4 py-2 text-xs font-semibold text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-700 rounded-xl cursor-pointer"
                >
                  취소
                </button>
                <button
                  type="button"
                  disabled={
                    importResult.hasErrors ||
                    importResult.calculators.length === 0 ||
                    isSavingImport
                  }
                  onClick={handleSaveImport}
                  className="flex items-center gap-1.5 px-5 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-45 disabled:cursor-not-allowed rounded-xl shadow-sm cursor-pointer"
                >
                  {isSavingImport ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <CheckCircle2 size={14} />
                  )}
                  저장 ({importResult.calculators.length}개 반영)
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs">
          <div className="bg-white dark:bg-neutral-900 rounded-2xl max-w-sm w-full p-6 shadow-2xl border border-neutral-200 dark:border-neutral-800 text-center">
            <div className="w-12 h-12 rounded-full bg-rose-100 dark:bg-rose-900/30 text-rose-600 dark:text-rose-400 mx-auto flex items-center justify-center mb-4">
              <Trash2 size={22} />
            </div>
            <h4 className="text-base font-bold text-neutral-900 dark:text-white mb-1">
              &lsquo;{deleteTarget.title}&rsquo; 삭제
            </h4>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mb-6">
              Firestore에서 해당 점수제 계산기 문서를 삭제합니다. 계속하시겠습니까?
            </p>
            <div className="flex items-center justify-center gap-2">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 text-xs font-semibold text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-xl cursor-pointer"
              >
                취소
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleConfirmDelete}
                className="flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-rose-600 hover:bg-rose-700 rounded-xl shadow-sm cursor-pointer"
              >
                {isDeleting && <Loader2 size={13} className="animate-spin" />}
                삭제하기
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
