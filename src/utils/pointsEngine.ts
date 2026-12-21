import {
  PointsCalculatorV2,
  PointsItemV2,
  PointsPeriodV2,
  PointsRuleV2,
  PointsSectionV2,
} from '../types';

export interface PointsRuleEvaluation {
  rule: PointsRuleV2;
  targetSectionName: string;
  currentValue: number;
  targetValue: number;
  passed: boolean;
  shortfall: number;
}

export interface PointsOrBranchEvaluation {
  branch: string;
  passed: boolean;
  rules: PointsRuleEvaluation[];
}

export interface PointsOrGroupEvaluation {
  orGroup: string;
  passed: boolean;
  branches: PointsOrBranchEvaluation[];
}

export interface PointsTopLevelSectionSummary {
  section: PointsSectionV2;
  score: number;
  rawScore: number;
  cap: number | null;
}

export interface PointsSelectedEstimatedItem {
  sectionId: string;
  sectionName: string;
  item: PointsItemV2;
  count: number;
}

export interface PointsCalculationResult {
  totalScore: number;
  sectionScores: Record<string, number>;
  sectionRawScores: Record<string, number>;
  topLevelSectionScores: PointsTopLevelSectionSummary[];
  ruleResults: PointsRuleEvaluation[];
  standaloneRuleResults: PointsRuleEvaluation[];
  orGroupResults: PointsOrGroupEvaluation[];
  passed: boolean;
  matchedPeriod: PointsPeriodV2 | null;
  selectedEstimatedItems: PointsSelectedEstimatedItem[];
}

/**
 * Evaluates a `when` condition string against active switch IDs.
 * - '' -> always true
 * - '스위치켬:ID' -> true iff ID is enabled
 * - '스위치끔:ID' -> true iff ID is NOT enabled
 */
export function evaluateSwitchCondition(
  when: string | undefined | null,
  activeSwitchSet: ReadonlySet<string>
): boolean {
  const expr = (when || '').trim();
  if (!expr) return true;
  if (expr.startsWith('스위치켬:')) {
    const switchId = expr.slice('스위치켬:'.length).trim();
    return switchId.length > 0 && activeSwitchSet.has(switchId);
  }
  if (expr.startsWith('스위치끔:')) {
    const switchId = expr.slice('스위치끔:'.length).trim();
    return switchId.length > 0 && !activeSwitchSet.has(switchId);
  }
  return false;
}

/**
 * Normalizes a numeric selection count for a given item and section select mode.
 */
export function getEffectiveItemCount(
  item: PointsItemV2,
  selectMode: PointsSectionV2['selectMode'],
  selections: Record<string, number>
): number {
  if (item.status === '미확인' || item.points === null || item.points === undefined) {
    return 0;
  }
  const raw = Number(selections[item.id] || 0);
  if (!Number.isFinite(raw) || raw <= 0) return 0;

  if (selectMode === '건수') {
    const floored = Math.floor(raw);
    if (floored <= 0) return 0;
    if (item.maxCount !== null && item.maxCount !== undefined && Number.isFinite(item.maxCount)) {
      return Math.min(floored, Math.max(0, Math.floor(item.maxCount)));
    }
    return floored;
  }

  return 1;
}

/**
 * Pure calculation engine for PointsCalculatorV2.
 */
export function calculatePoints(
  calculator: PointsCalculatorV2,
  selections: Record<string, number>,
  activeSwitchIds: Iterable<string> = []
): PointsCalculationResult {
  const activeSwitchSet = new Set<string>(activeSwitchIds);
  const sections = [...(calculator.sections || [])].sort((a, b) => a.order - b.order);

  const sectionById = new Map<string, PointsSectionV2>();
  const childrenByParent = new Map<string, PointsSectionV2[]>();

  for (const sec of sections) {
    sectionById.set(sec.id, sec);
    const parentKey = (sec.parentId || '').trim();
    const list = childrenByParent.get(parentKey) || [];
    list.push(sec);
    childrenByParent.set(parentKey, list);
  }

  const sectionScores: Record<string, number> = {};
  const sectionRawScores: Record<string, number> = {};
  const selectedItemCountInSubtree: Record<string, number> = {};
  const selectedEstimatedItems: PointsSelectedEstimatedItem[] = [];

  // Collect estimated items once per section traversal
  for (const sec of sections) {
    const items = [...(sec.items || [])].sort((a, b) => a.order - b.order);
    for (const item of items) {
      const count = getEffectiveItemCount(item, sec.selectMode, selections);
      if (count > 0 && item.status === '추정') {
        selectedEstimatedItems.push({
          sectionId: sec.id,
          sectionName: sec.name,
          item,
          count,
        });
      }
    }
  }

  const computeSection = (sectionId: string, visiting: Set<string>): { score: number; rawScore: number; selectedCount: number } => {
    if (sectionId in sectionScores) {
      return {
        score: sectionScores[sectionId],
        rawScore: sectionRawScores[sectionId],
        selectedCount: selectedItemCountInSubtree[sectionId] || 0,
      };
    }
    if (visiting.has(sectionId)) {
      return { score: 0, rawScore: 0, selectedCount: 0 };
    }
    const sec = sectionById.get(sectionId);
    if (!sec) {
      return { score: 0, rawScore: 0, selectedCount: 0 };
    }

    visiting.add(sectionId);

    let directScore = 0;
    let directSelectedCount = 0;

    for (const item of sec.items || []) {
      const count = getEffectiveItemCount(item, sec.selectMode, selections);
      if (count > 0 && item.points !== null) {
        directScore += item.points * count;
        directSelectedCount += 1;
      }
    }

    let childScoreSum = 0;
    let childSelectedCount = 0;
    const children = childrenByParent.get(sectionId) || [];
    for (const child of children) {
      const res = computeSection(child.id, visiting);
      childScoreSum += res.score;
      childSelectedCount += res.selectedCount;
    }

    visiting.delete(sectionId);

    const rawScore = directScore + childScoreSum;
    let finalScore = rawScore;
    if (sec.cap !== null && sec.cap !== undefined && Number.isFinite(sec.cap)) {
      const limit = Math.abs(sec.cap);
      finalScore = Math.max(-limit, Math.min(limit, rawScore));
    }

    sectionRawScores[sectionId] = rawScore;
    sectionScores[sectionId] = finalScore;
    selectedItemCountInSubtree[sectionId] = directSelectedCount + childSelectedCount;

    return {
      score: finalScore,
      rawScore,
      selectedCount: directSelectedCount + childSelectedCount,
    };
  };

  for (const sec of sections) {
    computeSection(sec.id, new Set<string>());
  }

  const topLevelSections = childrenByParent.get('') || [];
  let totalScore = 0;
  const topLevelSectionScores: PointsTopLevelSectionSummary[] = topLevelSections.map((sec) => {
    const score = sectionScores[sec.id] ?? 0;
    const rawScore = sectionRawScores[sec.id] ?? 0;
    totalScore += score;
    return {
      section: sec,
      score,
      rawScore,
      cap: sec.cap ?? null,
    };
  });

  // Evaluate applicable pass rules
  const applicableRules = (calculator.rules || []).filter((rule) =>
    evaluateSwitchCondition(rule.when, activeSwitchSet)
  );

  const evaluateRule = (rule: PointsRuleV2): PointsRuleEvaluation => {
    const targetSec = rule.targetSectionId ? sectionById.get(rule.targetSectionId) : undefined;
    let currentValue = 0;

    if (rule.kind === '총점이상') {
      currentValue = totalScore;
    } else if (rule.kind === '묶음이상') {
      currentValue = sectionScores[rule.targetSectionId] ?? 0;
    } else if (rule.kind === '필수개수') {
      currentValue = selectedItemCountInSubtree[rule.targetSectionId] ?? 0;
    }

    const passed = currentValue >= rule.value;
    const shortfall = passed ? 0 : Math.max(0, rule.value - currentValue);

    return {
      rule,
      targetSectionName: targetSec?.name || (rule.kind === '총점이상' ? '총점' : rule.targetSectionId),
      currentValue,
      targetValue: rule.value,
      passed,
      shortfall,
    };
  };

  const ruleResults = applicableRules.map(evaluateRule);
  const standaloneRuleResults: PointsRuleEvaluation[] = [];
  const orGroupMap = new Map<string, Map<string, PointsRuleEvaluation[]>>();

  for (const evalResult of ruleResults) {
    const groupKey = (evalResult.rule.orGroup || '').trim();
    if (!groupKey) {
      standaloneRuleResults.push(evalResult);
    } else {
      const branchKey = (evalResult.rule.branch || '').trim() || evalResult.rule.id;
      let branchMap = orGroupMap.get(groupKey);
      if (!branchMap) {
        branchMap = new Map<string, PointsRuleEvaluation[]>();
        orGroupMap.set(groupKey, branchMap);
      }
      const list = branchMap.get(branchKey) || [];
      list.push(evalResult);
      branchMap.set(branchKey, list);
    }
  }

  const orGroupResults: PointsOrGroupEvaluation[] = [];
  for (const [orGroup, branchMap] of orGroupMap.entries()) {
    const branches: PointsOrBranchEvaluation[] = [];
    for (const [branch, rulesInBranch] of branchMap.entries()) {
      branches.push({
        branch,
        passed: rulesInBranch.every((r) => r.passed),
        rules: rulesInBranch,
      });
    }
    orGroupResults.push({
      orGroup,
      passed: branches.some((b) => b.passed),
      branches,
    });
  }

  const standalonePassed = standaloneRuleResults.every((r) => r.passed);
  const orGroupsPassed = orGroupResults.every((g) => g.passed);
  const passed = standalonePassed && orGroupsPassed;

  // Evaluate stay period rows in ascending order
  const sortedPeriods = [...(calculator.periods || [])]
    .filter((p) => evaluateSwitchCondition(p.when, activeSwitchSet))
    .sort((a, b) => a.order - b.order);

  let matchedPeriod: PointsPeriodV2 | null = null;
  for (const p of sortedPeriods) {
    const hasMin = p.minTotal !== null && p.minTotal !== undefined;
    const hasMax = p.maxTotal !== null && p.maxTotal !== undefined;
    const hasOrSection = Boolean(
      (p.orSectionId || '').trim() &&
        p.orSectionMin !== null &&
        p.orSectionMin !== undefined
    );

    let totalMatch = false;
    if (hasMin || hasMax) {
      const geMin = !hasMin || totalScore >= (p.minTotal as number);
      const leMax = !hasMax || totalScore <= (p.maxTotal as number);
      totalMatch = geMin && leMax;
    } else if (!hasOrSection) {
      // Neither total bounds nor orSection specified -> unconditional fallback row
      totalMatch = true;
    }

    const orSectionMatch =
      hasOrSection &&
      (sectionScores[p.orSectionId.trim()] ?? 0) >= (p.orSectionMin as number);

    if (totalMatch || orSectionMatch) {
      matchedPeriod = p;
      break;
    }
  }

  return {
    totalScore,
    sectionScores,
    sectionRawScores,
    topLevelSectionScores,
    ruleResults,
    standaloneRuleResults,
    orGroupResults,
    passed,
    matchedPeriod,
    selectedEstimatedItems,
  };
}

export interface PointsCalculatorMatch {
  calculator: PointsCalculatorV2;
  switchOn: string[];
}

function normalizeExactVisaCode(code: string | undefined | null): string {
  return String(code || '').trim().toUpperCase().replace(/\s+/g, '');
}

/**
 * Finds enabled points calculators linked to the given taskContent and visaCode.
 * Matches visaCode strictly (case/whitespace-insensitive) with NO parent visa fallback.
 * If taskContent or visaCode is empty, returns [].
 */
export function findPointsCalculatorsForTask(
  calculators: PointsCalculatorV2[],
  taskContent: string,
  visaCode: string
): PointsCalculatorMatch[] {
  const trimmedTask = (taskContent || '').trim();
  const targetVisa = normalizeExactVisaCode(visaCode);
  if (!trimmedTask || !targetVisa || !Array.isArray(calculators) || calculators.length === 0) {
    return [];
  }

  const matchedById = new Map<string, { calculator: PointsCalculatorV2; switches: Set<string> }>();

  for (const calc of calculators) {
    if (!calc || calc.enabled === false) continue;
    const links = calc.links || [];
    if (links.length === 0) continue;

    for (const link of links) {
      const linkVisa = normalizeExactVisaCode(link.visaCode);
      if (!linkVisa || linkVisa !== targetVisa) continue;

      const keyword = (link.taskKeyword || '').trim();
      if (keyword && !trimmedTask.includes(keyword)) continue;

      let entry = matchedById.get(calc.id);
      if (!entry) {
        entry = { calculator: calc, switches: new Set<string>() };
        matchedById.set(calc.id, entry);
      }
      const sw = (link.switchOn || '').trim();
      if (sw) {
        entry.switches.add(sw);
      }
    }
  }

  return Array.from(matchedById.values())
    .sort(
      (a, b) =>
        a.calculator.order - b.calculator.order ||
        a.calculator.title.localeCompare(b.calculator.title, 'ko-KR')
    )
    .map(({ calculator, switches }) => ({
      calculator,
      switchOn: Array.from(switches),
    }));
}
