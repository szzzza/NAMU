import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Award,
  BookOpen,
  Calculator,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCheck,
  Info,
  Loader2,
  Minus,
  Plus,
  Printer,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';
import {
  PointsCalculatorV2,
  PointsItemV2,
  PointsPrereqV2,
  PointsSectionKind,
  PointsSectionV2,
  UserProfile,
} from '../types';
import {
  PointsRuleEvaluation,
  calculatePoints,
} from '../utils/pointsEngine';
import { PointsAutoBuildResult, PointsAutoMatchedItem } from '../utils/pointsAutoFill';
import { usePointsCalculators } from '../hooks/usePointsCalculators';
import { useAutoHideScrollbar } from '../hooks/useAutoHideScrollbar';

export interface PointsCalculatorReloadPayload {
  selections: Record<string, number>;
  switches?: string[];
  autoInfo?: PointsAutoBuildResult;
}

interface Props {
  profile?: UserProfile;
  embedded?: boolean;
  calculatorId?: string;
  initialSwitches?: string[];
  initialSelections?: Record<string, number>;
  autoInfo?: PointsAutoBuildResult;
  onReloadAuto?: () => PointsCalculatorReloadPayload | void;
  onClose?: () => void;
}

const KIND_BADGE_STYLE: Record<PointsSectionKind, string> = {
  기본: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
  필수: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300',
  선택: 'bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300',
  가점: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
  감점: 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300',
};

const PREREQ_KIND_STYLE: Record<
  PointsPrereqV2['kind'],
  { label: string; badge: string; border: string }
> = {
  기본요건: {
    label: '기본요건',
    badge: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
    border: 'border-blue-200/70 dark:border-blue-900/40',
  },
  제외대상: {
    label: '제외대상',
    badge: 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300',
    border: 'border-rose-200/70 dark:border-rose-900/40',
  },
  점수제면제: {
    label: '점수제면제',
    badge: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
    border: 'border-emerald-200/70 dark:border-emerald-900/40',
  },
};

function formatRuleTitle(ev: PointsRuleEvaluation): string {
  if (ev.rule.description && ev.rule.description.trim()) {
    return ev.rule.description.trim();
  }
  if (ev.rule.kind === '총점이상') {
    return `총점 ${ev.targetValue}점 이상`;
  }
  if (ev.rule.kind === '묶음이상') {
    return `${ev.targetSectionName} ${ev.targetValue}점 이상`;
  }
  return `${ev.targetSectionName} ${ev.targetValue}개 이상 선택`;
}

function formatRuleUnit(kind: PointsRuleEvaluation['rule']['kind']): string {
  return kind === '필수개수' ? '개' : '점';
}

function formatItemPoints(points: number | null, isCountMode: boolean): string {
  if (points === null || points === undefined) return '미확인';
  const sign = points > 0 ? '+' : '';
  return isCountMode ? `${sign}${points}점/건` : `${sign}${points}점`;
}

function formatSectionScoreLabel(
  score: number,
  cap: number | null,
  kind: PointsSectionKind
): string {
  const scoreStr = score > 0 && kind === '가점' ? `+${score}` : `${score}`;
  if (cap !== null && cap !== undefined) {
    const absCap = Math.abs(cap);
    if (kind === '감점') {
      return `${score}점 / 상한 -${absCap}점`;
    }
    return `${scoreStr} / ${absCap}점`;
  }
  return `${scoreStr}점`;
}

function buildSwitchesMap(ids?: string[]): Record<string, boolean> {
  const map: Record<string, boolean> = {};
  for (const id of ids || []) {
    if (id) map[id] = true;
  }
  return map;
}

export default function PointsCalculator({
  profile: _profile,
  embedded = false,
  calculatorId,
  initialSwitches,
  initialSelections,
  autoInfo,
  onReloadAuto,
}: Props) {
  const { calculators: allCalculators, loading, error: loadError } = usePointsCalculators();
  const calculators = useMemo(
    () => allCalculators.filter((c) => c.enabled),
    [allCalculators]
  );

  const [selectedCalcId, setSelectedCalcId] = useState<string>(calculatorId || '');
  const [selections, setSelections] = useState<Record<string, number>>(
    () => (initialSelections ? { ...initialSelections } : {})
  );
  const [activeSwitches, setActiveSwitches] = useState<Record<string, boolean>>(
    () => buildSwitchesMap(initialSwitches)
  );
  const [checkedPrereqs, setCheckedPrereqs] = useState<Record<string, boolean>>({});
  const [isInfoModalOpen, setIsInfoModalOpen] = useState(false);

  const [activeAutoInfo, setActiveAutoInfo] = useState<PointsAutoBuildResult | undefined>(autoInfo);
  const [autoItemIds, setAutoItemIds] = useState<Set<string>>(
    () => new Set((autoInfo?.autoItems || []).map((i) => i.itemId))
  );
  const [isAutoDetailOpen, setIsAutoDetailOpen] = useState(false);
  const [isReloadConfirming, setIsReloadConfirming] = useState(false);

  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [calcSearch, setCalcSearch] = useState('');
  const [isPrereqsOpen, setIsPrereqsOpen] = useState(true);
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const resultPanelRef = useRef<HTMLElement | null>(null);

  const resultScrollRef = useAutoHideScrollbar<HTMLDivElement>();
  const modalBodyScrollRef = useAutoHideScrollbar<HTMLDivElement>();
  const prereqsScrollRef = useAutoHideScrollbar<HTMLDivElement>();
  const dropdownListScrollRef = useAutoHideScrollbar<HTMLDivElement>();

  const handleScrollToResult = () => {
    resultPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  useEffect(() => {
    if (!isInfoModalOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setIsInfoModalOpen(false);
      }
    };
    document.addEventListener('keydown', handleEsc, true);
    return () => {
      document.removeEventListener('keydown', handleEsc, true);
    };
  }, [isInfoModalOpen]);

  useEffect(() => {
    if (!isDropdownOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsDropdownOpen(false);
        setCalcSearch('');
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsDropdownOpen(false);
        setCalcSearch('');
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    if (calculators.length >= 8) {
      requestAnimationFrame(() => searchInputRef.current?.focus());
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isDropdownOpen, calculators.length]);

  useEffect(() => {
    if (calculatorId) {
      setSelectedCalcId(calculatorId);
      return;
    }
    setSelectedCalcId((prev) => {
      if (prev && calculators.some((c) => c.id === prev)) return prev;
      return calculators[0]?.id || '';
    });
  }, [calculatorId, calculators]);

  const currentCalc = useMemo(() => {
    if (calculatorId) {
      return (
        calculators.find((c) => c.id === calculatorId) ||
        allCalculators.find((c) => c.id === calculatorId) ||
        null
      );
    }
    return calculators.find((c) => c.id === selectedCalcId) || calculators[0] || null;
  }, [calculatorId, calculators, allCalculators, selectedCalcId]);

  const autoItemMap = useMemo(() => {
    const map = new Map<string, PointsAutoMatchedItem>();
    for (const entry of activeAutoInfo?.autoItems || []) {
      map.set(entry.itemId, entry);
    }
    return map;
  }, [activeAutoInfo]);

  const candidateItemMap = useMemo(() => {
    const map = new Map<string, PointsAutoMatchedItem>();
    for (const entry of activeAutoInfo?.candidateItems || []) {
      map.set(entry.itemId, entry);
    }
    return map;
  }, [activeAutoInfo]);

  // Switch calculator -> reset interactive state
  const handleSelectCalc = (calcId: string) => {
    setIsDropdownOpen(false);
    setCalcSearch('');
    if (calcId === selectedCalcId) return;
    setSelectedCalcId(calcId);
    setSelections({});
    setActiveSwitches({});
    setCheckedPrereqs({});
    setAutoItemIds(new Set());
    setIsInfoModalOpen(false);
    setIsPrereqsOpen(true);
  };

  const handleReset = () => {
    setSelections({});
    setActiveSwitches({});
    setCheckedPrereqs({});
    setAutoItemIds(new Set());
    setIsReloadConfirming(false);
  };

  const handleConfirmReloadAuto = () => {
    setIsReloadConfirming(false);
    if (!onReloadAuto) return;
    const payload = onReloadAuto();
    if (payload) {
      setSelections({ ...(payload.selections || {}) });
      if (payload.switches) {
        setActiveSwitches(buildSwitchesMap(payload.switches));
      }
      setActiveAutoInfo(payload.autoInfo);
      setAutoItemIds(new Set((payload.autoInfo?.autoItems || []).map((i) => i.itemId)));
    }
  };

  const handlePrint = () => {
    window.print();
  };

  const activeSwitchIds = useMemo(
    () => Object.entries(activeSwitches).filter(([, on]) => on).map(([id]) => id),
    [activeSwitches]
  );

  const calcResult = useMemo(() => {
    if (!currentCalc) return null;
    return calculatePoints(currentCalc, selections, activeSwitchIds);
  }, [currentCalc, selections, activeSwitchIds]);

  const sectionTree = useMemo(() => {
    if (!currentCalc) return { topLevel: [] as PointsSectionV2[], childrenMap: new Map<string, PointsSectionV2[]>() };
    const sorted = [...(currentCalc.sections || [])].sort((a, b) => a.order - b.order);
    const childrenMap = new Map<string, PointsSectionV2[]>();
    for (const sec of sorted) {
      const parentKey = (sec.parentId || '').trim();
      const list = childrenMap.get(parentKey) || [];
      list.push(sec);
      childrenMap.set(parentKey, list);
    }
    return {
      topLevel: childrenMap.get('') || [],
      childrenMap,
    };
  }, [currentCalc]);

  const groupedPrereqs = useMemo(() => {
    if (!currentCalc) return [] as Array<{ kind: PointsPrereqV2['kind']; items: PointsPrereqV2[] }>;
    const order: PointsPrereqV2['kind'][] = ['기본요건', '제외대상', '점수제면제'];
    return order
      .map((kind) => ({
        kind,
        items: (currentCalc.prereqs || []).filter((p) => p.kind === kind),
      }))
      .filter((g) => g.items.length > 0);
  }, [currentCalc]);

  const prereqCounts = useMemo(() => {
    const all = groupedPrereqs.flatMap((g) => g.items);
    const checked = all.filter((p) => checkedPrereqs[p.id]).length;
    return { checked, total: all.length };
  }, [groupedPrereqs, checkedPrereqs]);

  const dropdownGroups = useMemo(() => {
    const sorted = [...calculators].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    const q = calculators.length >= 8 ? calcSearch.trim().toLowerCase() : '';
    const filtered = q
      ? sorted.filter(
          (c) =>
            (c.visaCode || '').toLowerCase().includes(q) ||
            (c.title || '').toLowerCase().includes(q)
        )
      : sorted;

    const groups: Array<{ visaCode: string; items: PointsCalculatorV2[] }> = [];
    const groupByCode = new Map<string, { visaCode: string; items: PointsCalculatorV2[] }>();
    for (const calc of filtered) {
      const code = (calc.visaCode || '').trim();
      let group = groupByCode.get(code);
      if (!group) {
        group = { visaCode: code, items: [] };
        groupByCode.set(code, group);
        groups.push(group);
      }
      group.items.push(calc);
    }
    return groups;
  }, [calculators, calcSearch]);

  const ruleSourceRows = useMemo(() => {
    if (!currentCalc) return [] as Array<{ id: string; title: string; source: string }>;
    const sectionNameById = new Map<string, string>();
    for (const sec of currentCalc.sections || []) {
      sectionNameById.set(sec.id, sec.name);
    }
    return (currentCalc.rules || []).map((r) => {
      const targetName = r.targetSectionId
        ? sectionNameById.get(r.targetSectionId) || r.targetSectionId
        : '총점';
      const fallbackTitle =
        r.kind === '총점이상'
          ? `총점 ${r.value}점 이상`
          : r.kind === '묶음이상'
          ? `${targetName} ${r.value}점 이상`
          : `${targetName} ${r.value}개 이상 선택`;
      return {
        id: r.id,
        title: (r.description || '').trim() || fallbackTitle,
        source: (r.source || '').trim(),
      };
    });
  }, [currentCalc]);

  // Selection handlers (manual change removes "자동" badge on touched items)
  const handleToggleSingle = (section: PointsSectionV2, item: PointsItemV2) => {
    if (item.status === '미확인' || item.points === null) return;
    setAutoItemIds((prev) => {
      let changed = false;
      const next = new Set(prev);
      for (const sibling of section.items) {
        if (next.delete(sibling.id)) changed = true;
      }
      return changed ? next : prev;
    });
    setSelections((prev) => {
      const next = { ...prev };
      const wasSelected = (prev[item.id] || 0) > 0;
      for (const sibling of section.items) {
        delete next[sibling.id];
      }
      if (!wasSelected) {
        next[item.id] = 1;
      }
      return next;
    });
  };

  const handleToggleMultiple = (item: PointsItemV2) => {
    if (item.status === '미확인' || item.points === null) return;
    setAutoItemIds((prev) => {
      if (!prev.has(item.id)) return prev;
      const next = new Set(prev);
      next.delete(item.id);
      return next;
    });
    setSelections((prev) => {
      const next = { ...prev };
      if ((prev[item.id] || 0) > 0) {
        delete next[item.id];
      } else {
        next[item.id] = 1;
      }
      return next;
    });
  };

  const handleChangeCount = (item: PointsItemV2, rawVal: number) => {
    if (item.status === '미확인' || item.points === null) return;
    setAutoItemIds((prev) => {
      if (!prev.has(item.id)) return prev;
      const next = new Set(prev);
      next.delete(item.id);
      return next;
    });
    let nextVal = Number.isFinite(rawVal) ? Math.floor(rawVal) : 0;
    if (nextVal < 0) nextVal = 0;
    if (item.maxCount !== null && item.maxCount !== undefined && Number.isFinite(item.maxCount)) {
      nextVal = Math.min(nextVal, Math.max(0, Math.floor(item.maxCount)));
    }
    setSelections((prev) => {
      const next = { ...prev };
      if (nextVal <= 0) {
        delete next[item.id];
      } else {
        next[item.id] = nextVal;
      }
      return next;
    });
  };

  const renderSection = (section: PointsSectionV2, depth = 0): React.ReactNode => {
    if (!calcResult) return null;
    const score = calcResult.sectionScores[section.id] ?? 0;
    const rawScore = calcResult.sectionRawScores[section.id] ?? 0;
    const isCapped = section.cap !== null && section.cap !== undefined && rawScore !== score;
    const sortedItems = [...(section.items || [])].sort((a, b) => a.order - b.order);
    const childSections = sectionTree.childrenMap.get(section.id) || [];
    const isDeduction = section.kind === '감점';

    return (
      <div
        key={section.id}
        className={
          depth === 0
            ? 'bg-white dark:bg-neutral-900 rounded-2xl p-5 sm:p-6 border border-neutral-200/80 dark:border-neutral-800 shadow-sm space-y-4'
            : 'bg-neutral-50/70 dark:bg-neutral-800/40 rounded-xl p-4 border border-neutral-200/70 dark:border-neutral-700/70 space-y-3'
        }
      >
        {/* Section Header */}
        <div className="flex flex-wrap items-start justify-between gap-2 pb-2.5 border-b border-neutral-100 dark:border-neutral-800">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${KIND_BADGE_STYLE[section.kind]}`}
              >
                {section.kind}
              </span>
              <h3
                className={
                  depth === 0
                    ? 'text-base font-extrabold text-neutral-900 dark:text-white'
                    : 'text-sm font-bold text-neutral-800 dark:text-neutral-100'
                }
              >
                {section.name}
              </h3>
              {sortedItems.length > 0 && (
                <span className="text-[11px] font-medium text-neutral-400">
                  {section.selectMode === '하나만'
                    ? '단일 선택 (재클릭 해제)'
                    : section.selectMode === '여러개'
                    ? '다중 선택'
                    : '건수 입력'}
                </span>
              )}
            </div>
            {section.description && (
              <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
                {section.description}
              </p>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <span
              className={`text-sm font-extrabold font-mono px-2.5 py-1 rounded-lg ${
                isDeduction
                  ? score < 0
                    ? 'bg-rose-50 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300'
                    : 'bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300'
                  : score > 0
                  ? 'bg-blue-50 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300'
                  : 'bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300'
              }`}
            >
              {formatSectionScoreLabel(score, section.cap ?? null, section.kind)}
            </span>
            {isCapped && (
              <span
                className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300"
                title={`상한 적용 전 합계: ${rawScore}점`}
              >
                상한 적용
              </span>
            )}
          </div>
        </div>

        {/* Direct Items */}
        {sortedItems.length > 0 && (
          <div
            className={
              section.selectMode === '건수'
                ? 'space-y-2'
                : 'grid grid-cols-1 md:grid-cols-2 gap-2.5'
            }
          >
            {sortedItems.map((item) => {
              const isUnverified = item.status === '미확인' || item.points === null;
              const isEstimated = item.status === '추정';
              const currentCount = selections[item.id] || 0;
              const isSelected = currentCount > 0;
              const isNegative = (item.points ?? 0) < 0 || isDeduction;

              if (section.selectMode === '건수') {
                const subtotal =
                  !isUnverified && item.points !== null ? item.points * currentCount : 0;
                const maxLimit =
                  item.maxCount !== null && item.maxCount !== undefined ? item.maxCount : undefined;

                return (
                  <div
                    key={item.id}
                    className={`flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl border transition-colors ${
                      isUnverified
                        ? 'bg-neutral-100/70 dark:bg-neutral-800/30 border-neutral-200 dark:border-neutral-800 opacity-55 cursor-not-allowed'
                        : isSelected
                        ? isNegative
                          ? 'bg-rose-50/70 dark:bg-rose-950/20 border-rose-300 dark:border-rose-800'
                          : 'bg-blue-50/60 dark:bg-blue-950/25 border-blue-300 dark:border-blue-800'
                        : 'bg-neutral-50/70 dark:bg-neutral-800/40 border-neutral-200/70 dark:border-neutral-700/70'
                    }`}
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs sm:text-sm font-bold text-neutral-800 dark:text-neutral-100">
                          {item.name}
                        </span>
                        {isEstimated && (
                          <span
                            title={item.statusReason || '매뉴얼 대조 확인 필요'}
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 cursor-help"
                          >
                            <AlertTriangle size={10} />
                            확인 필요
                          </span>
                        )}
                        {isUnverified && (
                          <span
                            title={item.statusReason || '배점 미확인'}
                            className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-neutral-200 text-neutral-600 dark:bg-neutral-700 dark:text-neutral-300 cursor-help"
                          >
                            미확인
                          </span>
                        )}
                      </div>
                      {(item.note || maxLimit !== undefined) && (
                        <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                          {item.note}
                          {item.note && maxLimit !== undefined ? ' · ' : ''}
                          {maxLimit !== undefined ? `최대 ${maxLimit}건` : ''}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span
                        className={`text-xs font-extrabold font-mono ${
                          isUnverified
                            ? 'text-neutral-400'
                            : isNegative
                            ? 'text-rose-600 dark:text-rose-400'
                            : 'text-blue-600 dark:text-blue-400'
                        }`}
                      >
                        {formatItemPoints(item.points, true)}
                      </span>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={isUnverified || currentCount <= 0}
                          onClick={() => handleChangeCount(item, currentCount - 1)}
                          aria-label={`${item.name} 건수 감소`}
                          className="w-7 h-7 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 flex items-center justify-center text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                        >
                          <Minus size={13} />
                        </button>
                        <input
                          type="number"
                          min={0}
                          max={maxLimit}
                          disabled={isUnverified}
                          value={currentCount}
                          onChange={(e) =>
                            handleChangeCount(item, parseInt(e.target.value || '0', 10))
                          }
                          aria-label={`${item.name} 건수`}
                          className="w-12 text-center py-1 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-bold text-neutral-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-50"
                        />
                        <button
                          type="button"
                          disabled={
                            isUnverified ||
                            (maxLimit !== undefined && currentCount >= maxLimit)
                          }
                          onClick={() => handleChangeCount(item, currentCount + 1)}
                          aria-label={`${item.name} 건수 증가`}
                          className="w-7 h-7 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 flex items-center justify-center text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
                        >
                          <Plus size={13} />
                        </button>
                      </div>

                      {currentCount > 0 && (
                        <span
                          className={`text-xs font-extrabold font-mono min-w-[46px] text-right ${
                            isNegative
                              ? 'text-rose-600 dark:text-rose-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {subtotal > 0 ? `+${subtotal}` : subtotal}점
                        </span>
                      )}
                    </div>
                  </div>
                );
              }

              // '하나만' (radio toggleable) or '여러개' (checkbox)
              const isRadio = section.selectMode === '하나만';
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={isUnverified}
                  onClick={() =>
                    isRadio
                      ? handleToggleSingle(section, item)
                      : handleToggleMultiple(item)
                  }
                  className={`flex items-start justify-between gap-2.5 p-3 rounded-xl border text-left transition-all ${
                    isUnverified
                      ? 'bg-neutral-100/70 dark:bg-neutral-800/30 border-neutral-200 dark:border-neutral-800 opacity-55 cursor-not-allowed'
                      : isSelected
                      ? isNegative
                        ? 'bg-rose-50/80 dark:bg-rose-950/25 border-rose-400 dark:border-rose-700 ring-1 ring-rose-300/60 dark:ring-rose-800/60 cursor-pointer'
                        : 'bg-blue-50/80 dark:bg-blue-950/30 border-blue-400 dark:border-blue-700 ring-1 ring-blue-300/60 dark:ring-blue-800/60 cursor-pointer'
                      : 'bg-neutral-50/70 dark:bg-neutral-800/40 border-neutral-200/70 dark:border-neutral-700/70 hover:bg-neutral-100/80 dark:hover:bg-neutral-800/80 cursor-pointer'
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    <span
                      className={`mt-0.5 w-4 h-4 shrink-0 flex items-center justify-center border ${
                        isRadio ? 'rounded-full' : 'rounded'
                      } ${
                        isSelected
                          ? isNegative
                            ? 'border-rose-600 bg-rose-600 text-white'
                            : 'border-blue-600 bg-blue-600 text-white'
                          : 'border-neutral-300 dark:border-neutral-600 bg-white dark:bg-neutral-900'
                      }`}
                    >
                      {isSelected &&
                        (isRadio ? (
                          <span className="w-1.5 h-1.5 rounded-full bg-white" />
                        ) : (
                          <svg
                            viewBox="0 0 12 12"
                            className="w-2.5 h-2.5 stroke-current fill-none"
                            strokeWidth="2.2"
                          >
                            <path d="M2 6.5L4.5 9L10 3" />
                          </svg>
                        ))}
                    </span>

                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`text-xs sm:text-sm font-semibold leading-snug ${
                            isUnverified
                              ? 'text-neutral-400 dark:text-neutral-500'
                              : 'text-neutral-800 dark:text-neutral-100'
                          }`}
                        >
                          {item.name}
                        </span>
                        {isSelected && autoItemIds.has(item.id) && (
                          <span
                            title={autoItemMap.get(item.id)?.source || '입력값으로 자동 선택됨'}
                            className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-blue-100 text-blue-700 dark:bg-blue-900/50 dark:text-blue-300"
                          >
                            자동
                          </span>
                        )}
                        {!isSelected && candidateItemMap.has(item.id) && (
                          <span
                            title={
                              candidateItemMap.get(item.id)?.note ||
                              candidateItemMap.get(item.id)?.source ||
                              '해당 여부를 확인해 선택해 주세요'
                            }
                            className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300"
                          >
                            확인
                          </span>
                        )}
                        {isEstimated && (
                          <span
                            title={item.statusReason || '매뉴얼 대조 확인 필요'}
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 cursor-help"
                          >
                            <AlertTriangle size={10} />
                            확인 필요
                          </span>
                        )}
                        {isUnverified && (
                          <span
                            title={item.statusReason || '배점 미확인'}
                            className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-neutral-200 text-neutral-600 dark:bg-neutral-700 dark:text-neutral-300 cursor-help"
                          >
                            미확인
                          </span>
                        )}
                      </div>
                      {item.note && (
                        <p className="text-[11px] text-neutral-500 dark:text-neutral-400 leading-snug">
                          {item.note}
                        </p>
                      )}
                    </div>
                  </div>

                  <span
                    className={`shrink-0 text-xs font-extrabold font-mono px-2 py-0.5 rounded-md ${
                      isUnverified
                        ? 'bg-neutral-200/70 text-neutral-500 dark:bg-neutral-800 dark:text-neutral-500'
                        : isNegative
                        ? 'bg-rose-100/80 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300'
                        : section.kind === '가점'
                        ? 'bg-emerald-100/80 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                        : 'bg-blue-100/80 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300'
                    }`}
                  >
                    {formatItemPoints(item.points, false)}
                  </span>
                </button>
              );
            })}
          </div>
        )}

        {/* Child Sections */}
        {childSections.length > 0 && (
          <div className="space-y-3 pt-1">
            {childSections.map((child) => renderSection(child, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  if (loading) {
    return (
      <div className="py-20 flex flex-col items-center justify-center gap-3 text-neutral-500 dark:text-neutral-400">
        <Loader2 size={28} className="animate-spin text-blue-600" />
        <p className="text-sm font-semibold">점수제 계산기를 불러오는 중입니다...</p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="p-6 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-sm font-medium flex items-center gap-2.5">
        <XCircle size={18} />
        <span>{loadError}</span>
      </div>
    );
  }

  if (calculators.length === 0 || !currentCalc || !calcResult) {
    return (
      <div className="bg-white dark:bg-neutral-900 rounded-2xl p-10 border border-neutral-200 dark:border-neutral-800 text-center space-y-3">
        <Calculator size={40} className="mx-auto text-neutral-400" />
        <h2 className="text-lg font-bold text-neutral-900 dark:text-white">
          사용 가능한 점수제 계산기가 없습니다
        </h2>
        <p className="text-sm text-neutral-500 dark:text-neutral-400 max-w-md mx-auto">
          관리자 설정 &gt; 점수제 계산기 설정에서 엑셀 파일로 계산기를 등록하거나 사용 여부를 켜주세요.
        </p>
      </div>
    );
  }

  const progressPct =
    currentCalc.maxScore && currentCalc.maxScore > 0
      ? Math.max(0, Math.min(100, (calcResult.totalScore / currentCalc.maxScore) * 100))
      : 0;

  return (
    <div className={embedded ? 'space-y-4' : 'space-y-6'}>
      {/* Header Banner (full hero on standalone page, compact summary strip in embedded modal) */}
      {!embedded ? (
        <div className="bg-gradient-to-r from-blue-900 via-indigo-900 to-slate-900 text-white rounded-2xl p-6 sm:p-7 shadow-xl relative overflow-hidden">
          <div className="absolute right-0 top-0 bottom-0 opacity-10 flex items-center pr-8 pointer-events-none">
            <Calculator size={200} />
          </div>
          <div className="relative z-10 max-w-3xl">
            <div className="inline-flex items-center gap-2 bg-blue-500/20 text-blue-200 border border-blue-400/30 px-3 py-1 rounded-lg text-xs font-semibold mb-3">
              <Sparkles size={14} className="text-blue-300" />
              출입국 점수제 비자 시뮬레이션
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
              {currentCalc.title}
            </h1>
            <p className="text-blue-100/85 text-sm mt-2 leading-relaxed">
              {currentCalc.taskScope || currentCalc.passSummary || '체류자격별 점수제 요건을 선택하고 합격 여부 및 체류기간을 확인합니다.'}
            </p>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 bg-neutral-50 dark:bg-neutral-800/60 px-4 py-3 rounded-xl border border-neutral-200/80 dark:border-neutral-700/80">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="px-2 py-0.5 rounded-md text-xs font-extrabold bg-blue-600 text-white">
                {currentCalc.visaCode}
              </span>
              <span className="text-sm font-extrabold text-neutral-900 dark:text-white">
                {currentCalc.title}
              </span>
            </div>
            {(currentCalc.taskScope || currentCalc.passSummary) && (
              <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
                {currentCalc.taskScope || currentCalc.passSummary}
              </p>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0 print:hidden">
            <button
              type="button"
              onClick={handleReset}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200/70 dark:hover:bg-neutral-700 rounded-lg transition-colors cursor-pointer"
            >
              <RotateCcw size={14} />
              초기화
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200/70 dark:hover:bg-neutral-700 rounded-lg transition-colors cursor-pointer"
            >
              <Printer size={14} />
              인쇄 / 저장
            </button>
          </div>
        </div>
      )}

      {/* Auto-Fill Banner (when opened with customer/job-seeker autoInfo) */}
      {activeAutoInfo && (
        <div className="rounded-2xl border border-blue-200/80 dark:border-blue-900/60 bg-blue-50/60 dark:bg-blue-950/25 p-4 space-y-3 print:hidden">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <span className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold text-blue-800 dark:text-blue-200">
                <Sparkles size={15} className="text-blue-600 dark:text-blue-400 shrink-0" />
                {activeAutoInfo.autoItems.length > 0
                  ? `입력된 정보로 ${activeAutoInfo.autoItems.length}개 항목을 미리 선택했어요`
                  : '입력된 정보로 자동 선택된 항목이 없어요'}
              </span>
              {activeAutoInfo.autoItems.length > 0 && (
                <button
                  type="button"
                  onClick={() => setIsAutoDetailOpen((prev) => !prev)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold text-blue-700 dark:text-blue-300 bg-white/80 dark:bg-neutral-900/60 border border-blue-200 dark:border-blue-800 hover:bg-blue-100/70 dark:hover:bg-blue-900/40 cursor-pointer"
                >
                  <span>{isAutoDetailOpen ? '내역 접기' : '근거 보기'}</span>
                  {isAutoDetailOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                </button>
              )}
            </div>

            {onReloadAuto && (
              <div className="flex items-center gap-1.5 shrink-0">
                {isReloadConfirming ? (
                  <div className="flex items-center gap-1.5 bg-white dark:bg-neutral-900 px-2.5 py-1 rounded-lg border border-blue-300 dark:border-blue-700 shadow-xs">
                    <span className="text-[11px] font-semibold text-neutral-700 dark:text-neutral-200">
                      현재 선택을 덮어쓸까요?
                    </span>
                    <button
                      type="button"
                      onClick={handleConfirmReloadAuto}
                      className="px-2 py-0.5 rounded text-[11px] font-bold bg-blue-600 text-white hover:bg-blue-700 cursor-pointer"
                    >
                      확인
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsReloadConfirming(false)}
                      className="px-2 py-0.5 rounded text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
                    >
                      취소
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setIsReloadConfirming(true)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold text-blue-700 dark:text-blue-300 bg-white dark:bg-neutral-900 border border-blue-200 dark:border-blue-800 hover:bg-blue-100/70 dark:hover:bg-blue-900/40 transition-colors cursor-pointer"
                  >
                    <RotateCcw size={12} />
                    입력값 다시 불러오기
                  </button>
                )}
              </div>
            )}
          </div>

          {isAutoDetailOpen && activeAutoInfo.autoItems.length > 0 && (
            <div className="rounded-xl bg-white/85 dark:bg-neutral-900/70 border border-blue-200/70 dark:border-blue-900/50 p-3 space-y-1.5">
              {activeAutoInfo.autoItems.map((entry) => (
                <div
                  key={`${entry.itemId}-${entry.input}`}
                  className="flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <span className="font-semibold text-neutral-800 dark:text-neutral-100">
                    [{entry.sectionName}] {entry.itemName}{' '}
                    <span className="font-mono text-blue-600 dark:text-blue-400">
                      ({entry.points > 0 ? `+${entry.points}` : entry.points}점)
                    </span>
                  </span>
                  <span className="text-[11px] text-neutral-500 dark:text-neutral-400">
                    {entry.source}
                  </span>
                </div>
              ))}
            </div>
          )}

          {activeAutoInfo.candidateItems.length > 0 && (
            <div className="rounded-xl bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200/90 dark:border-amber-800/60 p-3 space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-amber-800 dark:text-amber-200">
                <AlertTriangle size={14} className="text-amber-600 dark:text-amber-400 shrink-0" />
                확인 필요 {activeAutoInfo.candidateItems.length}개
              </div>
              <ul className="space-y-1">
                {activeAutoInfo.candidateItems.map((cand) => (
                  <li
                    key={cand.itemId}
                    className="text-[11px] sm:text-xs text-amber-900/90 dark:text-amber-200/90 leading-snug"
                  >
                    <span className="font-bold">[{cand.sectionName}] {cand.itemName}</span>
                    {cand.note ? ` — ${cand.note}` : ''}
                    <span className="text-amber-700/80 dark:text-amber-300/80 ml-1">
                      ({cand.source})
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {activeAutoInfo.missingInputs.length > 0 && (
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
              구직 정보에 입력하면 자동 반영: {activeAutoInfo.missingInputs.join(', ')}
            </p>
          )}
        </div>
      )}

      {/* Calculator Selector Dropdown + Actions (standalone only) */}
      {!embedded && (
      <div
        className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-neutral-900 p-2.5 sm:px-3.5 rounded-2xl border border-neutral-200/80 dark:border-neutral-800 shadow-sm print:hidden"
      >
        {!embedded && (
          <div ref={dropdownRef} className="relative flex-1 min-w-[240px] max-w-xl">
            <button
              type="button"
              role="combobox"
              aria-expanded={isDropdownOpen}
              aria-haspopup="listbox"
              onClick={() => {
                setIsDropdownOpen((prev) => {
                  if (prev) setCalcSearch('');
                  return !prev;
                });
              }}
              className="w-full flex items-center justify-between gap-2.5 px-3.5 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50/70 dark:bg-neutral-800/60 hover:border-blue-400 dark:hover:border-blue-500 transition-colors text-left cursor-pointer"
            >
              <span className="flex items-center gap-2 min-w-0">
                <span className="shrink-0 px-2 py-0.5 rounded-md text-xs font-extrabold bg-blue-600 text-white">
                  {currentCalc.visaCode}
                </span>
                <span className="text-sm font-bold text-neutral-900 dark:text-white truncate">
                  {currentCalc.title}
                </span>
              </span>
              <ChevronDown
                size={16}
                className={`shrink-0 text-neutral-400 transition-transform duration-150 ${
                  isDropdownOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {isDropdownOpen && (
              <div
                role="listbox"
                className="absolute left-0 right-0 top-full mt-1.5 z-40 bg-white dark:bg-neutral-900 rounded-xl border border-neutral-200 dark:border-neutral-700 shadow-xl overflow-hidden"
              >
                {calculators.length >= 8 && (
                  <div className="p-2 border-b border-neutral-100 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-800/40">
                    <div className="relative flex items-center">
                      <Search
                        size={14}
                        className="absolute left-2.5 text-neutral-400 pointer-events-none"
                      />
                      <input
                        ref={searchInputRef}
                        type="text"
                        value={calcSearch}
                        onChange={(e) => setCalcSearch(e.target.value)}
                        placeholder="체류자격 또는 계산기 이름 검색..."
                        className="w-full pl-8 pr-7 py-1.5 text-xs sm:text-sm rounded-lg border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-neutral-900 dark:text-white placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                      {calcSearch && (
                        <button
                          type="button"
                          onClick={() => {
                            setCalcSearch('');
                            searchInputRef.current?.focus();
                          }}
                          aria-label="검색어 지우기"
                          className="absolute right-2 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 cursor-pointer"
                        >
                          <X size={13} />
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <div
                  ref={dropdownListScrollRef}
                  className="max-h-80 overflow-y-auto auto-hide-scroll py-1"
                >
                  {dropdownGroups.length === 0 ? (
                    <div className="px-4 py-6 text-center text-xs text-neutral-400">
                      검색 결과가 없습니다.
                    </div>
                  ) : (
                    dropdownGroups.map((group) => {
                      const hasMultiple = group.items.length > 1;
                      return (
                        <div key={group.visaCode || '_ungrouped'}>
                          {hasMultiple && (
                            <div className="px-3.5 py-1.5 text-[11px] font-extrabold text-neutral-500 dark:text-neutral-400 bg-neutral-50/90 dark:bg-neutral-800/70 border-y border-neutral-100 dark:border-neutral-800">
                              {group.visaCode}
                            </div>
                          )}
                          {group.items.map((calc) => {
                            const isActive = calc.id === currentCalc.id;
                            return (
                              <button
                                key={calc.id}
                                type="button"
                                role="option"
                                aria-selected={isActive}
                                onClick={() => handleSelectCalc(calc.id)}
                                className={`w-full flex items-center justify-between gap-2.5 py-2 text-left text-xs sm:text-sm transition-colors cursor-pointer ${
                                  hasMultiple ? 'pl-5 pr-3.5' : 'px-3.5'
                                } ${
                                  isActive
                                    ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-200 font-bold'
                                    : 'text-neutral-700 dark:text-neutral-200 hover:bg-neutral-100/80 dark:hover:bg-neutral-800/80 font-medium'
                                }`}
                              >
                                <span className="flex items-center gap-2 min-w-0">
                                  <span
                                    className={`shrink-0 px-1.5 py-0.5 rounded text-[11px] font-extrabold ${
                                      isActive
                                        ? 'bg-blue-600 text-white'
                                        : 'bg-blue-50 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300'
                                    }`}
                                  >
                                    {calc.visaCode}
                                  </span>
                                  <span className="truncate">{calc.title}</span>
                                </span>
                                {isActive && (
                                  <Check
                                    size={15}
                                    className="shrink-0 text-blue-600 dark:text-blue-400"
                                  />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleReset}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg transition-colors cursor-pointer"
          >
            <RotateCcw size={14} />
            초기화
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg transition-colors cursor-pointer"
          >
            <Printer size={14} />
            인쇄 / 저장
          </button>
        </div>
      </div>
      )}

      {/* Full-Width Prereqs Checklist (above switches & result panel) */}
      {groupedPrereqs.length > 0 && (
        <div className="bg-white dark:bg-neutral-900 rounded-2xl p-4 sm:p-5 border border-neutral-200/80 dark:border-neutral-800 shadow-sm">
          <div
            className={`flex flex-wrap items-center justify-between gap-2 ${
              isPrereqsOpen
                ? 'border-b border-neutral-100 dark:border-neutral-800 pb-3 mb-4'
                : ''
            }`}
          >
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <h3 className="text-sm sm:text-base font-extrabold text-neutral-900 dark:text-white flex items-center gap-2">
                <ClipboardCheck size={18} className="text-blue-600 shrink-0" />
                기본요건 · 제외대상 · 점수제면제 확인
              </h3>
              <span className="text-[11px] text-neutral-400 font-medium">
                점수 합산 무관
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <span className="text-xs font-bold font-mono px-2 py-0.5 rounded-md bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300">
                {prereqCounts.checked} / {prereqCounts.total}
              </span>
              <button
                type="button"
                onClick={() => setIsPrereqsOpen((prev) => !prev)}
                aria-expanded={isPrereqsOpen}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
              >
                <span>{isPrereqsOpen ? '접기' : '펼치기'}</span>
                {isPrereqsOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
              </button>
            </div>
          </div>

          {isPrereqsOpen && (
            <div
              ref={prereqsScrollRef}
              className={`max-h-80 overflow-y-auto auto-hide-scroll grid grid-cols-1 gap-3.5 ${
                groupedPrereqs.length === 2
                  ? 'md:grid-cols-2'
                  : groupedPrereqs.length >= 3
                  ? 'md:grid-cols-2 lg:grid-cols-3'
                  : ''
              }`}
            >
              {groupedPrereqs.map((group) => {
                const meta = PREREQ_KIND_STYLE[group.kind];
                return (
                  <div
                    key={group.kind}
                    className={`p-3.5 sm:p-4 rounded-xl border ${meta.border} bg-neutral-50/50 dark:bg-neutral-800/30 space-y-2.5`}
                  >
                    <span
                      className={`inline-block px-2 py-0.5 rounded-md text-[11px] font-bold ${meta.badge}`}
                    >
                      {meta.label}
                    </span>
                    <div className="space-y-2">
                      {group.items.map((pr) => {
                        const checked = !!checkedPrereqs[pr.id];
                        const sourceText = (pr.source || '').trim();
                        return (
                          <div
                            key={pr.id}
                            className="flex items-start justify-between gap-2"
                          >
                            <label className="flex items-start gap-2 text-xs sm:text-sm text-neutral-700 dark:text-neutral-200 cursor-pointer flex-1 min-w-0">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) =>
                                  setCheckedPrereqs((prev) => ({
                                    ...prev,
                                    [pr.id]: e.target.checked,
                                  }))
                                }
                                className="mt-0.5 w-4 h-4 shrink-0 rounded text-blue-600 border-neutral-300 dark:border-neutral-600"
                              />
                              <span
                                className={`leading-snug ${
                                  checked ? 'line-through text-neutral-400' : ''
                                }`}
                              >
                                {pr.text}
                              </span>
                            </label>
                            {sourceText && (
                              <span
                                title={sourceText}
                                aria-label={`근거: ${sourceText}`}
                                className="relative group shrink-0 mt-0.5 inline-flex items-center text-neutral-400 hover:text-neutral-600 dark:text-neutral-500 dark:hover:text-neutral-300 cursor-help"
                              >
                                <BookOpen size={13} />
                                <span
                                  role="tooltip"
                                  className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 absolute right-full mr-2 top-1/2 -translate-y-1/2 z-30 w-max max-w-[220px] px-2.5 py-1.5 rounded-lg bg-neutral-900 dark:bg-neutral-700 text-white text-[11px] font-medium leading-snug shadow-lg whitespace-normal"
                                >
                                  {sourceText}
                                </span>
                              </span>
                            )}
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

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: Switches, Sections, Prereqs */}
        <div className="lg:col-span-8 space-y-5">
          {/* Top Switches */}
          {currentCalc.switches && currentCalc.switches.length > 0 && (
            <div className="bg-indigo-50/60 dark:bg-indigo-950/25 rounded-2xl p-4 sm:p-5 border border-indigo-200/70 dark:border-indigo-900/50 space-y-3">
              <div className="flex items-center gap-2 text-xs font-extrabold text-indigo-800 dark:text-indigo-300">
                <SlidersHorizontal size={15} />
                <span>적용 조건 스위치</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {currentCalc.switches.map((sw) => {
                  const isOn = !!activeSwitches[sw.id];
                  return (
                    <button
                      key={sw.id}
                      type="button"
                      onClick={() =>
                        setActiveSwitches((prev) => ({ ...prev, [sw.id]: !prev[sw.id] }))
                      }
                      className={`flex items-start justify-between gap-3 p-3 rounded-xl border text-left transition-all cursor-pointer ${
                        isOn
                          ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                          : 'bg-white dark:bg-neutral-900 text-neutral-800 dark:text-neutral-200 border-indigo-200/80 dark:border-neutral-700 hover:border-indigo-400'
                      }`}
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="text-xs sm:text-sm font-bold">{sw.name}</div>
                        {sw.description && (
                          <p
                            className={`text-[11px] leading-snug ${
                              isOn
                                ? 'text-indigo-100'
                                : 'text-neutral-500 dark:text-neutral-400'
                            }`}
                          >
                            {sw.description}
                          </p>
                        )}
                      </div>
                      <span
                        className={`shrink-0 mt-0.5 w-10 h-5 rounded-full p-0.5 transition-colors flex items-center ${
                          isOn
                            ? 'bg-white/30 justify-end'
                            : 'bg-neutral-200 dark:bg-neutral-700 justify-start'
                        }`}
                      >
                        <span className="w-4 h-4 rounded-full bg-white shadow-xs" />
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Sections Tree */}
          {sectionTree.topLevel.map((sec) => renderSection(sec, 0))}
        </div>

        {/* Right Column: Result Summary Panel */}
        <aside
          ref={resultPanelRef}
          className={`lg:col-span-4 ${
            embedded
              ? 'lg:sticky lg:top-4 scroll-mt-4'
              : 'lg:sticky lg:top-[85px] scroll-mt-[85px]'
          } print:static`}
        >
          <div
            ref={resultScrollRef}
            className={`bg-white dark:bg-neutral-900 rounded-2xl p-5 sm:p-6 border border-neutral-200/80 dark:border-neutral-800 shadow-lg space-y-5 ${
              embedded
                ? 'lg:max-h-[calc(100vh-32px)]'
                : 'lg:max-h-[calc(100vh-101px)]'
            } lg:overflow-y-auto auto-hide-scroll print:max-h-none print:overflow-visible`}
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-2 border-b border-neutral-100 dark:border-neutral-800 pb-3">
              <div className="flex items-center gap-1.5 min-w-0">
                <Award size={16} className="text-blue-600 shrink-0" />
                <span className="text-xs font-extrabold text-neutral-500 dark:text-neutral-400 truncate">
                  {currentCalc.visaCode} 산정 결과
                </span>
                <button
                  type="button"
                  onClick={() => setIsInfoModalOpen(true)}
                  title="유의사항·근거 보기"
                  aria-label="유의사항·근거 보기"
                  className="relative group shrink-0 inline-flex items-center justify-center text-blue-500 dark:text-blue-400 opacity-70 hover:opacity-100 transition-opacity cursor-pointer"
                >
                  <Info size={16} />
                  <span
                    role="tooltip"
                    className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity duration-150 absolute left-1/2 -translate-x-1/2 top-full mt-1.5 z-40 w-max px-2 py-1 rounded-md bg-neutral-900 dark:bg-neutral-700 text-white text-[11px] font-medium shadow-lg whitespace-nowrap"
                  >
                    유의사항·근거 보기
                  </span>
                </button>
              </div>
              {currentCalc.maxScore !== null && (
                <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 shrink-0">
                  만점 {currentCalc.maxScore}점
                </span>
              )}
            </div>

            {/* Big Total Score & Pass Badge */}
            <div className="text-center py-1 space-y-3">
              <div className="inline-flex items-baseline gap-1.5">
                <span className="text-5xl font-black font-mono text-neutral-900 dark:text-white tracking-tight">
                  {calcResult.totalScore}
                </span>
                <span className="text-lg font-bold text-neutral-400">
                  {currentCalc.maxScore !== null ? `/ ${currentCalc.maxScore}점` : '점'}
                </span>
              </div>

              <div>
                {calcResult.passed ? (
                  <div className="inline-flex items-center gap-1.5 bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 px-4 py-2 rounded-xl font-bold text-sm">
                    <CheckCircle2 size={18} className="text-emerald-600 dark:text-emerald-400" />
                    합격 기준 충족
                  </div>
                ) : (
                  <div className="inline-flex items-center gap-1.5 bg-rose-50 dark:bg-rose-900/30 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 px-4 py-2 rounded-xl font-bold text-sm">
                    <XCircle size={18} className="text-rose-600 dark:text-rose-400" />
                    기준 미충족 (불합격)
                  </div>
                )}
              </div>
            </div>

            {/* Progress Bar (only when maxScore exists) */}
            {currentCalc.maxScore !== null && currentCalc.maxScore > 0 && (
              <div className="space-y-1">
                <div className="w-full h-2.5 bg-neutral-100 dark:bg-neutral-800 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      calcResult.passed ? 'bg-emerald-500' : 'bg-blue-600'
                    }`}
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
                <div className="flex justify-between text-[11px] font-mono text-neutral-400">
                  <span>0점</span>
                  <span>{Math.round(progressPct)}%</span>
                  <span>{currentCalc.maxScore}점</span>
                </div>
              </div>
            )}

            {/* Stay Period */}
            {currentCalc.periods && currentCalc.periods.length > 0 && (
              <div className="p-3.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-900/50 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-indigo-700 dark:text-indigo-300 flex items-center gap-1.5">
                    <Calendar size={14} />
                    예상 허가 체류기간
                  </span>
                  <span className="text-sm font-extrabold text-indigo-900 dark:text-indigo-200">
                    {calcResult.matchedPeriod ? calcResult.matchedPeriod.period : '해당 없음'}
                  </span>
                </div>
                {calcResult.matchedPeriod?.stage && (
                  <div className="text-[11px] font-semibold text-indigo-700/90 dark:text-indigo-300/90">
                    {calcResult.matchedPeriod.stage}
                  </div>
                )}
                {calcResult.matchedPeriod?.note && (
                  <div className="text-[11px] text-indigo-600/80 dark:text-indigo-400">
                    {calcResult.matchedPeriod.note}
                  </div>
                )}
              </div>
            )}

            {/* Pass Rules Evaluation */}
            <div className="space-y-2.5 pt-3 border-t border-neutral-100 dark:border-neutral-800">
              <h4 className="text-xs font-extrabold text-neutral-500 dark:text-neutral-400 uppercase tracking-wider">
                통과 조건 판정
              </h4>

              {calcResult.ruleResults.length === 0 ? (
                <p className="text-xs text-neutral-400">적용 중인 통과 조건이 없습니다.</p>
              ) : (
                <div className="space-y-2">
                  {/* Standalone AND rules */}
                  {calcResult.standaloneRuleResults.map((ev) => {
                    const unit = formatRuleUnit(ev.rule.kind);
                    return (
                      <div
                        key={ev.rule.id}
                        className={`p-2.5 rounded-xl border text-xs flex items-start justify-between gap-2 ${
                          ev.passed
                            ? 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-200/70 dark:border-emerald-900/40'
                            : 'bg-rose-50/60 dark:bg-rose-950/20 border-rose-200/70 dark:border-rose-900/40'
                        }`}
                      >
                        <div className="flex items-start gap-2 min-w-0">
                          {ev.passed ? (
                            <CheckCircle2
                              size={15}
                              className="text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5"
                            />
                          ) : (
                            <XCircle
                              size={15}
                              className="text-rose-600 dark:text-rose-400 shrink-0 mt-0.5"
                            />
                          )}
                          <div className="min-w-0">
                            <div className="font-bold text-neutral-800 dark:text-neutral-100">
                              {formatRuleTitle(ev)}
                            </div>
                            <div className="text-[11px] text-neutral-500 dark:text-neutral-400 font-mono">
                              현재 {ev.currentValue}
                              {unit} / 기준 {ev.targetValue}
                              {unit}
                            </div>
                          </div>
                        </div>
                        <span
                          className={`shrink-0 font-bold whitespace-nowrap ${
                            ev.passed
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {ev.passed ? '충족' : `${ev.shortfall}${unit} 부족`}
                        </span>
                      </div>
                    );
                  })}

                  {/* OR-Group rules */}
                  {calcResult.orGroupResults.map((group) => (
                    <div
                      key={group.orGroup}
                      className={`p-3 rounded-xl border space-y-2 ${
                        group.passed
                          ? 'bg-emerald-50/40 dark:bg-emerald-950/15 border-emerald-200 dark:border-emerald-900/40'
                          : 'bg-rose-50/40 dark:bg-rose-950/15 border-rose-200 dark:border-rose-900/40'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[11px] font-bold">
                        <span className="text-neutral-700 dark:text-neutral-200">
                          택일 조건 ({group.orGroup}) — 아래 분기 중 1개 이상 충족
                        </span>
                        <span
                          className={
                            group.passed
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }
                        >
                          {group.passed ? '충족' : '미충족'}
                        </span>
                      </div>

                      <div className="space-y-1.5">
                        {group.branches.map((br) => (
                          <div
                            key={br.branch}
                            className="p-2 rounded-lg bg-white/80 dark:bg-neutral-900/70 border border-neutral-200/70 dark:border-neutral-800 space-y-1"
                          >
                            {group.branches.length > 1 && (
                              <div className="flex items-center justify-between text-[10px] font-bold text-neutral-500">
                                <span>분기: {br.branch}</span>
                                <span
                                  className={
                                    br.passed ? 'text-emerald-600' : 'text-neutral-400'
                                  }
                                >
                                  {br.passed ? 'O 충족' : 'X 미충족'}
                                </span>
                              </div>
                            )}
                            {br.rules.map((ev) => {
                              const unit = formatRuleUnit(ev.rule.kind);
                              return (
                                <div
                                  key={ev.rule.id}
                                  className="flex items-center justify-between gap-2 text-[11px]"
                                >
                                  <span className="flex items-center gap-1.5 min-w-0 text-neutral-700 dark:text-neutral-200">
                                    {ev.passed ? (
                                      <CheckCircle2
                                        size={12}
                                        className="text-emerald-600 shrink-0"
                                      />
                                    ) : (
                                      <XCircle
                                        size={12}
                                        className="text-rose-500 shrink-0"
                                      />
                                    )}
                                    <span className="truncate">{formatRuleTitle(ev)}</span>
                                  </span>
                                  <span
                                    className={`shrink-0 font-mono font-bold ${
                                      ev.passed ? 'text-emerald-600' : 'text-rose-600'
                                    }`}
                                  >
                                    {ev.passed
                                      ? `${ev.currentValue}${unit}`
                                      : `${ev.shortfall}${unit} 부족`}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

          </div>
        </aside>
      </div>

      {/* Mobile Fixed/Sticky Bottom Summary Bar (< lg) */}
      <div className="sticky bottom-3 z-30 lg:hidden print:hidden">
        <button
          type="button"
          onClick={handleScrollToResult}
          className="w-full flex items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-neutral-900/95 dark:bg-neutral-800/95 text-white backdrop-blur-md border border-white/10 shadow-xl cursor-pointer active:scale-[0.99] transition-transform"
        >
          <span className="flex items-center gap-2 min-w-0 text-sm font-bold truncate">
            <span className="font-mono whitespace-nowrap">
              총점 {calcResult.totalScore}
              {currentCalc.maxScore !== null ? ` / ${currentCalc.maxScore}점` : '점'}
            </span>
            <span className="text-neutral-500">·</span>
            <span
              className={`inline-flex items-center gap-1 whitespace-nowrap ${
                calcResult.passed ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {calcResult.passed ? (
                <CheckCircle2 size={15} className="shrink-0" />
              ) : (
                <XCircle size={15} className="shrink-0" />
              )}
              {calcResult.passed ? '합격' : '불합격'}
            </span>
          </span>
          <span className="shrink-0 inline-flex items-center gap-1 text-xs font-semibold text-blue-300">
            결과 보기
            <ChevronDown size={15} />
          </span>
        </button>
      </div>

      {/* 유의사항 · 근거 모달 */}
      {isInfoModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          data-points-info-modal="true"
          aria-labelledby="points-info-modal-title"
          onClick={() => setIsInfoModalOpen(false)}
          className="fixed inset-0 z-[150] flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs print:hidden"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl w-full max-w-xl max-h-[85vh] flex flex-col shadow-2xl overflow-hidden"
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-neutral-100 dark:border-neutral-800 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <Info size={18} className="text-blue-500 dark:text-blue-400 shrink-0" />
                <h3
                  id="points-info-modal-title"
                  className="text-base font-extrabold text-neutral-900 dark:text-white truncate"
                >
                  {currentCalc.visaCode} 유의사항 · 근거
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsInfoModalOpen(false)}
                aria-label="모달 닫기"
                className="p-1.5 rounded-lg text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Body */}
            <div
              ref={modalBodyScrollRef}
              className="flex-1 overflow-y-auto auto-hide-scroll p-5 space-y-5"
            >
              {/* 1. 유의사항 & 통과기준요약 */}
              <section className="space-y-2.5">
                <h4 className="text-xs font-extrabold text-neutral-500 dark:text-neutral-400 uppercase tracking-wider flex items-center gap-1.5">
                  <Info size={13} className="text-blue-500" />
                  유의사항 및 통과기준 요약
                </h4>
                {currentCalc.passSummary || currentCalc.notice ? (
                  <div className="space-y-2.5">
                    {currentCalc.passSummary && (
                      <div className="p-3.5 rounded-xl bg-blue-50/70 dark:bg-blue-950/25 border border-blue-200/70 dark:border-blue-900/50 space-y-1">
                        <div className="text-[11px] font-bold text-blue-700 dark:text-blue-300">
                          통과기준 요약
                        </div>
                        <p className="text-xs sm:text-sm text-neutral-800 dark:text-neutral-100 whitespace-pre-wrap leading-relaxed">
                          {currentCalc.passSummary}
                        </p>
                      </div>
                    )}
                    {currentCalc.notice && (
                      <div className="p-3.5 rounded-xl bg-neutral-50 dark:bg-neutral-800/50 border border-neutral-200/70 dark:border-neutral-700/70 space-y-1">
                        <div className="text-[11px] font-bold text-neutral-600 dark:text-neutral-300">
                          안내문 (유의사항)
                        </div>
                        <p className="text-xs sm:text-sm text-neutral-700 dark:text-neutral-200 whitespace-pre-wrap leading-relaxed">
                          {currentCalc.notice}
                        </p>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-neutral-400">등록된 유의사항 및 통과기준 요약이 없습니다.</p>
                )}
              </section>

              {/* 2. 통과 조건별 근거 */}
              <section className="space-y-2.5 pt-4 border-t border-neutral-100 dark:border-neutral-800">
                <h4 className="text-xs font-extrabold text-neutral-500 dark:text-neutral-400 uppercase tracking-wider flex items-center gap-1.5">
                  <BookOpen size={13} className="text-indigo-500" />
                  통과 조건별 근거 ({ruleSourceRows.length})
                </h4>
                {ruleSourceRows.length > 0 ? (
                  <div className="space-y-2">
                    {ruleSourceRows.map((row) => (
                      <div
                        key={row.id}
                        className="p-3 rounded-xl bg-neutral-50/80 dark:bg-neutral-800/50 border border-neutral-200/70 dark:border-neutral-700/70 space-y-1"
                      >
                        <div className="text-xs font-bold text-neutral-800 dark:text-neutral-100">
                          {row.title}
                        </div>
                        <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                          근거: {row.source || '미기재'}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-neutral-400">등록된 통과 조건이 없습니다.</p>
                )}
              </section>

              {/* 3. 선택한 항목 중 '추정' 항목 목록과 확인사유 */}
              <section className="space-y-2.5 pt-4 border-t border-neutral-100 dark:border-neutral-800">
                <h4 className="text-xs font-extrabold text-neutral-500 dark:text-neutral-400 uppercase tracking-wider flex items-center gap-1.5">
                  <AlertTriangle size={13} className="text-amber-500" />
                  선택한 항목 중 추정(확인 필요) 항목 ({calcResult.selectedEstimatedItems.length})
                </h4>
                {calcResult.selectedEstimatedItems.length > 0 ? (
                  <div className="space-y-2">
                    {calcResult.selectedEstimatedItems.map((entry) => (
                      <div
                        key={entry.item.id}
                        className="p-3 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/70 space-y-1"
                      >
                        <div className="text-xs font-bold text-amber-900 dark:text-amber-200">
                          [{entry.sectionName}] {entry.item.name}
                        </div>
                        <div className="text-[11px] text-amber-800/90 dark:text-amber-300/90">
                          확인사유: {entry.item.statusReason || '매뉴얼 대조 확인 필요'}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-neutral-400">
                    현재 선택한 항목 중 추정(확인 필요) 항목이 없습니다.
                  </p>
                )}
              </section>

              {/* 4. 계산기 근거 · 적용업무 */}
              <section className="space-y-2.5 pt-4 border-t border-neutral-100 dark:border-neutral-800">
                <h4 className="text-xs font-extrabold text-neutral-500 dark:text-neutral-400 uppercase tracking-wider">
                  계산기 근거 및 적용업무
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="p-3 rounded-xl bg-neutral-50/80 dark:bg-neutral-800/50 border border-neutral-200/70 dark:border-neutral-700/70 space-y-1">
                    <div className="text-[11px] font-bold text-neutral-500 dark:text-neutral-400">
                      계산기 근거
                    </div>
                    <div className="text-xs font-semibold text-neutral-800 dark:text-neutral-100 whitespace-pre-wrap">
                      {currentCalc.source || '미기재'}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-neutral-50/80 dark:bg-neutral-800/50 border border-neutral-200/70 dark:border-neutral-700/70 space-y-1">
                    <div className="text-[11px] font-bold text-neutral-500 dark:text-neutral-400">
                      적용업무
                    </div>
                    <div className="text-xs font-semibold text-neutral-800 dark:text-neutral-100 whitespace-pre-wrap">
                      {currentCalc.taskScope || '미기재'}
                    </div>
                  </div>
                </div>
              </section>
            </div>

            {/* Modal Footer */}
            <div className="flex items-center justify-end px-5 py-3.5 border-t border-neutral-100 dark:border-neutral-800 bg-neutral-50/60 dark:bg-neutral-800/30 shrink-0">
              <button
                type="button"
                onClick={() => setIsInfoModalOpen(false)}
                className="px-4 py-2 rounded-xl text-xs sm:text-sm font-bold bg-neutral-900 dark:bg-white text-white dark:text-neutral-900 hover:opacity-90 transition-opacity cursor-pointer"
              >
                닫기
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
