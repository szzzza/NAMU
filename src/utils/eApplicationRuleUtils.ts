import {
  EApplicationDayOfWeekPolicy,
  EApplicationMethod,
  EApplicationRule,
  EApplicationRuleResult,
} from '../types';

export type EApplicationEvaluationResult = 'possible' | 'impossible' | 'none';

export interface EApplicationEvaluationDetails {
  status: EApplicationEvaluationResult;
  applicationMethod: EApplicationMethod;
  dayOfWeekPolicy: EApplicationDayOfWeekPolicy;
}

export function extractVisaCode(raw?: string | null): string {
  const cleaned = String(raw || '').trim().toUpperCase();
  if (!cleaned) return '';
  return cleaned.split(/[\s(]/)[0].trim();
}

export function normalizeVisaCodeList(codes?: string[]): string[] {
  if (!Array.isArray(codes)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of codes) {
    const code = extractVisaCode(raw);
    if (!code || seen.has(code)) continue;
    seen.add(code);
    result.push(code);
  }
  return result;
}

export function parseVisaCodesCell(raw?: string | null): string[] {
  const text = String(raw || '').trim();
  if (!text) return [];
  const parts = text
    .split(/[;,\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  return normalizeVisaCodeList(parts);
}

export function serializeVisaCodes(codes?: string[]): string {
  return normalizeVisaCodeList(codes).join('; ');
}

export function normalizeTaskContentKey(raw?: string | null): string {
  return String(raw || '')
    .trim()
    .replace(/\s+/g, ' ');
}

/**
 * Checks whether a task's visa code matches a condition visa code.
 * A parent code like "E-7" matches both "E-7" and subcodes like "E-7-1", "E-7-4".
 * Empty task visa never matches a non-empty condition.
 */
export function doesVisaMatchCondition(
  taskVisaRaw: string | undefined | null,
  conditionVisaRaw: string
): boolean {
  const taskCode = extractVisaCode(taskVisaRaw);
  const condCode = extractVisaCode(conditionVisaRaw);
  if (!taskCode || !condCode) return false;
  return taskCode === condCode || taskCode.startsWith(`${condCode}-`);
}

/**
 * Evaluates e-application eligibility plus matched applicationMethod / dayOfWeekPolicy.
 * - Matches taskContent + currentVisaTypes (empty = any) + targetVisaTypes (empty = any).
 * - If any rule for the taskContent uses current or target visa conditions and that field is empty
 *   on the task, it will never return 'possible'.
 * - If multiple rules match, 'impossible' takes precedence over 'possible'.
 * - If no rule matches, returns status 'none'.
 */
export function evaluateEApplicationRuleDetails(
  rules: EApplicationRule[],
  params: {
    taskContent?: string | null;
    currentVisaType?: string | null;
    targetVisaType?: string | null;
  }
): EApplicationEvaluationDetails {
  const emptyResult: EApplicationEvaluationDetails = {
    status: 'none',
    applicationMethod: '',
    dayOfWeekPolicy: '',
  };

  const taskContentKey = normalizeTaskContentKey(params.taskContent);
  if (!taskContentKey || !Array.isArray(rules) || rules.length === 0) {
    return emptyResult;
  }

  const matchingTaskContentRules = rules.filter(
    (rule) => normalizeTaskContentKey(rule.taskContent) === taskContentKey
  );
  if (matchingTaskContentRules.length === 0) {
    return emptyResult;
  }

  const currentCode = extractVisaCode(params.currentVisaType);
  const targetCode = extractVisaCode(params.targetVisaType);

  const usesCurrentVisaCondition = matchingTaskContentRules.some(
    (rule) => normalizeVisaCodeList(rule.currentVisaTypes).length > 0
  );
  const usesTargetVisaCondition = matchingTaskContentRules.some(
    (rule) => normalizeVisaCodeList(rule.targetVisaTypes).length > 0
  );

  let hasPossible = false;
  let applicationMethod: EApplicationMethod = '';
  let dayOfWeekPolicy: EApplicationDayOfWeekPolicy = '';

  for (const rule of matchingTaskContentRules) {
    const currentConds = normalizeVisaCodeList(rule.currentVisaTypes);
    if (currentConds.length > 0) {
      if (!currentCode) continue;
      if (!currentConds.some((c) => doesVisaMatchCondition(currentCode, c))) {
        continue;
      }
    }

    const targetConds = normalizeVisaCodeList(rule.targetVisaTypes);
    if (targetConds.length > 0) {
      if (!targetCode) continue;
      if (!targetConds.some((c) => doesVisaMatchCondition(targetCode, c))) {
        continue;
      }
    }

    if (rule.result === 'impossible') {
      return {
        status: 'impossible',
        applicationMethod: '',
        dayOfWeekPolicy: '',
      };
    }
    if (rule.result === 'possible') {
      hasPossible = true;
      if (rule.applicationMethod === 'e_only') {
        applicationMethod = 'e_only';
      }
      if (rule.dayOfWeekPolicy === 'birth_year_5day') {
        dayOfWeekPolicy = 'birth_year_5day';
      }
    }
  }

  if (hasPossible) {
    if (
      (usesCurrentVisaCondition && !currentCode) ||
      (usesTargetVisaCondition && !targetCode)
    ) {
      return emptyResult;
    }
    return {
      status: 'possible',
      applicationMethod,
      dayOfWeekPolicy,
    };
  }

  return emptyResult;
}

export function evaluateEApplicationRules(
  rules: EApplicationRule[],
  params: {
    taskContent?: string | null;
    currentVisaType?: string | null;
    targetVisaType?: string | null;
  }
): EApplicationEvaluationResult {
  return evaluateEApplicationRuleDetails(rules, params).status;
}

export function buildEApplicationRuleSignature(input: {
  taskContent: string;
  currentVisaTypes: string[];
  targetVisaTypes: string[];
}): string {
  const tc = normalizeTaskContentKey(input.taskContent).toLowerCase();
  const cur = [...normalizeVisaCodeList(input.currentVisaTypes)].sort().join(',');
  const tgt = [...normalizeVisaCodeList(input.targetVisaTypes)].sort().join(',');
  return `${tc}||${cur}||${tgt}`;
}

export function parseEApplicationResultLabel(
  raw?: string | null
): EApplicationRuleResult | null {
  const v = String(raw || '').trim();
  if (v === '가능') return 'possible';
  if (v === '불가') return 'impossible';
  return null;
}

export function formatEApplicationResultLabel(result: EApplicationRuleResult): string {
  return result === 'possible' ? '가능' : '불가';
}

export function parseEApplicationMethodLabel(
  raw?: string | null
): EApplicationMethod | null {
  const v = String(raw || '').trim();
  if (!v) return '';
  if (v === '전자민원만' || v === 'e_only') return 'e_only';
  return null;
}

export function formatEApplicationMethodLabel(method?: EApplicationMethod): string {
  return method === 'e_only' ? '전자민원만' : '';
}

export function parseDayOfWeekPolicyLabel(
  raw?: string | null
): EApplicationDayOfWeekPolicy | null {
  const v = String(raw || '').trim();
  if (!v) return '';
  if (v === '출생연도 5부제' || v === '출생연도5부제' || v === 'birth_year_5day') {
    return 'birth_year_5day';
  }
  return null;
}

export function formatDayOfWeekPolicyLabel(
  policy?: EApplicationDayOfWeekPolicy
): string {
  return policy === 'birth_year_5day' ? '출생연도 5부제' : '';
}
