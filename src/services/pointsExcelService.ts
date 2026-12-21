import * as XLSX from 'xlsx';
import {
  PointsAutoInput,
  PointsAutoRuleV2,
  PointsCalculatorItem,
  PointsCalculatorV2,
  PointsItemV2,
  PointsLinkV2,
  PointsPeriodV2,
  PointsPrereqV2,
  PointsRuleV2,
  PointsSectionKind,
  PointsSectionV2,
  PointsSelectMode,
  PointsSwitchV2,
  PointsVerifyStatus,
} from '../types';

export const POINTS_EXCEL_SHEETS = {
  GUIDE: '안내',
  VERIFY_EXAMPLES: '검산예시',
  CALCULATORS: '계산기',
  SECTIONS: '구역',
  ITEMS: '항목',
  RULES: '통과조건',
  SWITCHES: '스위치',
  PERIODS: '체류기간',
  PREREQS: '기본요건',
  LINKS: '연결',
  AUTO_RULES: '자동선택',
} as const;

export const REQUIRED_SHEETS = [
  POINTS_EXCEL_SHEETS.CALCULATORS,
  POINTS_EXCEL_SHEETS.SECTIONS,
  POINTS_EXCEL_SHEETS.ITEMS,
  POINTS_EXCEL_SHEETS.RULES,
] as const;

export const POINTS_EXCEL_HEADERS = {
  [POINTS_EXCEL_SHEETS.CALCULATORS]: [
    '계산기ID',
    '체류자격',
    '계산기이름',
    '적용업무',
    '만점',
    '통과기준요약',
    '안내문',
    '근거',
    '순서',
    '사용여부',
  ],
  [POINTS_EXCEL_SHEETS.SECTIONS]: [
    '계산기ID',
    '묶음ID',
    '상위묶음ID',
    '묶음이름',
    '종류',
    '상한점수',
    '선택방식',
    '설명',
    '근거',
    '순서',
  ],
  [POINTS_EXCEL_SHEETS.ITEMS]: [
    '계산기ID',
    '묶음ID',
    '항목ID',
    '항목이름',
    '점수',
    '최대건수',
    '기준비고',
    '근거',
    '확인상태',
    '확인사유',
    '순서',
  ],
  [POINTS_EXCEL_SHEETS.RULES]: [
    '계산기ID',
    '조건ID',
    '조건종류',
    '대상묶음ID',
    '기준값',
    '적용조건',
    '택일그룹',
    '분기',
    '설명',
    '근거',
  ],
  [POINTS_EXCEL_SHEETS.SWITCHES]: [
    '계산기ID',
    '스위치ID',
    '스위치이름',
    '설명',
    '근거',
  ],
  [POINTS_EXCEL_SHEETS.PERIODS]: [
    '계산기ID',
    '순서',
    '단계',
    '적용조건',
    '총점이상',
    '총점이하',
    '또는묶음ID',
    '또는묶음점수이상',
    '허가기간',
    '비고',
    '근거',
  ],
  [POINTS_EXCEL_SHEETS.PREREQS]: [
    '계산기ID',
    '요건ID',
    '구분',
    '내용',
    '근거',
  ],
  [POINTS_EXCEL_SHEETS.LINKS]: [
    '계산기ID',
    '체류자격',
    '업무포함문구',
    '켤스위치',
    '비고',
  ],
  [POINTS_EXCEL_SHEETS.AUTO_RULES]: [
    '계산기ID',
    '항목ID',
    '입력값',
    '최소',
    '미만',
    '일치값',
    '방식',
    '비고',
  ],
} as const;

const VALID_SECTION_KINDS: ReadonlySet<string> = new Set<PointsSectionKind>([
  '기본',
  '필수',
  '선택',
  '가점',
  '감점',
]);
const VALID_SELECT_MODES: ReadonlySet<string> = new Set<PointsSelectMode>([
  '하나만',
  '여러개',
  '건수',
]);
const VALID_VERIFY_STATUSES: ReadonlySet<string> = new Set<PointsVerifyStatus>([
  '확정',
  '추정',
  '미확인',
]);
const VALID_RULE_KINDS: ReadonlySet<string> = new Set<PointsRuleV2['kind']>([
  '총점이상',
  '묶음이상',
  '필수개수',
]);
const VALID_PREREQ_KINDS: ReadonlySet<string> = new Set<PointsPrereqV2['kind']>([
  '기본요건',
  '제외대상',
  '점수제면제',
]);
const VALID_AUTO_INPUTS: ReadonlySet<string> = new Set<PointsAutoInput>([
  '나이',
  '학력',
  'TOPIK',
  'KIIP',
  '연소득',
  '현근무기간',
  '국내체류기간',
  '운전면허',
]);
const VALID_AUTO_MODES: ReadonlySet<string> = new Set<PointsAutoRuleV2['mode']>([
  '자동',
  '후보',
]);

export interface PointsExcelValidationIssue {
  level: 'error' | 'warning';
  sheet?: string;
  row?: number;
  calculatorId?: string;
  message: string;
}

export type PointsCalculatorDiffStatus = 'new' | 'changed' | 'unchanged';

export interface PointsImportPreviewItem {
  calculator: PointsCalculatorV2;
  diffStatus: PointsCalculatorDiffStatus;
  sectionCount: number;
  itemCount: number;
  ruleCount: number;
  estimatedCount: number;
  unverifiedCount: number;
  errorCount: number;
  warningCount: number;
}

export interface PointsExcelImportResult {
  calculators: PointsCalculatorV2[];
  previews: PointsImportPreviewItem[];
  errors: PointsExcelValidationIssue[];
  warnings: PointsExcelValidationIssue[];
  totalEstimatedCount: number;
  totalUnverifiedCount: number;
  hasErrors: boolean;
}

function asTrimmedString(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

function parseNullableNumber(
  value: unknown
): { value: number | null; invalid: boolean } {
  if (value === null || value === undefined) return { value: null, invalid: false };
  if (typeof value === 'number') {
    return Number.isFinite(value)
      ? { value, invalid: false }
      : { value: null, invalid: true };
  }
  const str = String(value).trim();
  if (str === '') return { value: null, invalid: false };
  const cleaned = str.replace(/,/g, '');
  const num = Number(cleaned);
  if (!Number.isFinite(num)) return { value: null, invalid: true };
  return { value: num, invalid: false };
}

function readSheetWithHeaderCheck(
  wb: XLSX.WorkBook,
  sheetName: keyof typeof POINTS_EXCEL_HEADERS,
  isRequired: boolean,
  errors: PointsExcelValidationIssue[]
): Array<{ rowNum: number; data: Record<string, unknown> }> {
  const ws = wb.Sheets[sheetName];
  if (!ws) {
    if (isRequired) {
      errors.push({
        level: 'error',
        sheet: sheetName,
        message: `필수 시트 '${sheetName}'가 없습니다.`,
      });
    }
    return [];
  }

  const rawRows = XLSX.utils.sheet_to_json<unknown[]>(ws, {
    header: 1,
    defval: '',
    blankrows: false,
  });

  const expectedHeaders = POINTS_EXCEL_HEADERS[sheetName];
  const headerRow = (rawRows[0] || []).map((cell) => asTrimmedString(cell));
  const headerSet = new Set(headerRow);
  const missingHeaders = expectedHeaders.filter((h) => !headerSet.has(h));

  if (missingHeaders.length > 0) {
    errors.push({
      level: 'error',
      sheet: sheetName,
      row: 1,
      message: `'${sheetName}' 시트 1행에 필수 열이 없습니다: ${missingHeaders.join(', ')}`,
    });
    return [];
  }

  const jsonRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, {
    defval: '',
    blankrows: true,
  });

  const result: Array<{ rowNum: number; data: Record<string, unknown> }> = [];
  for (let i = 0; i < jsonRows.length; i++) {
    const raw = jsonRows[i];
    const normalized: Record<string, unknown> = {};
    let hasAnyValue = false;
    for (const [k, v] of Object.entries(raw)) {
      const trimmedKey = k.trim();
      if (trimmedKey.startsWith('(참고)')) continue;
      normalized[trimmedKey] = v;
      if (asTrimmedString(v) !== '') {
        hasAnyValue = true;
      }
    }
    if (!hasAnyValue) continue;
    result.push({ rowNum: i + 2, data: normalized });
  }

  return result;
}

function validateWhenExpression(
  when: string,
  switchIdSet: ReadonlySet<string>,
  sheet: string,
  rowNum: number,
  calcId: string,
  errors: PointsExcelValidationIssue[]
) {
  if (!when) return;
  const match = when.match(/^스위치(켬|끔):(.+)$/);
  if (!match) {
    errors.push({
      level: 'error',
      sheet,
      row: rowNum,
      calculatorId: calcId,
      message: `적용조건 '${when}' 형식이 올바르지 않습니다. (빈 칸, '스위치켬:ID', '스위치끔:ID'만 허용)`,
    });
    return;
  }
  const switchId = match[2].trim();
  if (!switchId || !switchIdSet.has(switchId)) {
    errors.push({
      level: 'error',
      sheet,
      row: rowNum,
      calculatorId: calcId,
      message: `적용조건 '${when}'에서 참조한 스위치ID '${switchId}'가 '${calcId}' 계산기의 스위치 시트에 없습니다.`,
    });
  }
}

function canonicalizeCalculatorForDiff(calc: PointsCalculatorV2): string {
  const normalized = {
    id: calc.id.trim(),
    visaCode: (calc.visaCode || '').trim(),
    title: (calc.title || '').trim(),
    taskScope: (calc.taskScope || '').trim(),
    maxScore: calc.maxScore ?? null,
    passSummary: (calc.passSummary || '').trim(),
    notice: (calc.notice || '').trim(),
    source: (calc.source || '').trim(),
    order: calc.order ?? 0,
    enabled: Boolean(calc.enabled),
    sections: [...(calc.sections || [])]
      .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
      .map((s) => ({
        id: s.id.trim(),
        parentId: (s.parentId || '').trim(),
        name: (s.name || '').trim(),
        kind: s.kind,
        cap: s.cap ?? null,
        selectMode: s.selectMode,
        description: (s.description || '').trim(),
        source: (s.source || '').trim(),
        order: s.order ?? 0,
        items: [...(s.items || [])]
          .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
          .map((it) => ({
            id: it.id.trim(),
            name: (it.name || '').trim(),
            points: it.points ?? null,
            maxCount: it.maxCount ?? null,
            note: (it.note || '').trim(),
            source: (it.source || '').trim(),
            status: it.status,
            statusReason: (it.statusReason || '').trim(),
            order: it.order ?? 0,
          })),
      })),
    rules: [...(calc.rules || [])]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((r) => ({
        id: r.id.trim(),
        kind: r.kind,
        targetSectionId: (r.targetSectionId || '').trim(),
        value: r.value,
        when: (r.when || '').trim(),
        orGroup: (r.orGroup || '').trim(),
        branch: (r.branch || '').trim(),
        description: (r.description || '').trim(),
        source: (r.source || '').trim(),
      })),
    switches: [...(calc.switches || [])]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((sw) => ({
        id: sw.id.trim(),
        name: (sw.name || '').trim(),
        description: (sw.description || '').trim(),
        source: (sw.source || '').trim(),
      })),
    periods: [...(calc.periods || [])]
      .sort((a, b) => a.order - b.order || a.stage.localeCompare(b.stage))
      .map((p) => ({
        order: p.order ?? 0,
        stage: (p.stage || '').trim(),
        when: (p.when || '').trim(),
        minTotal: p.minTotal ?? null,
        maxTotal: p.maxTotal ?? null,
        orSectionId: (p.orSectionId || '').trim(),
        orSectionMin: p.orSectionMin ?? null,
        period: (p.period || '').trim(),
        note: (p.note || '').trim(),
        source: (p.source || '').trim(),
      })),
    prereqs: [...(calc.prereqs || [])]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((pr) => ({
        id: pr.id.trim(),
        kind: pr.kind,
        text: (pr.text || '').trim(),
        source: (pr.source || '').trim(),
      })),
    links: [...(calc.links || [])]
      .map((l) => ({
        visaCode: (l.visaCode || '').trim(),
        taskKeyword: (l.taskKeyword || '').trim(),
        switchOn: (l.switchOn || '').trim(),
        note: (l.note || '').trim(),
      }))
      .sort((a, b) =>
        `${a.visaCode}|${a.taskKeyword}|${a.switchOn}|${a.note}`.localeCompare(
          `${b.visaCode}|${b.taskKeyword}|${b.switchOn}|${b.note}`
        )
      ),
    autoRules: [...(calc.autoRules || [])]
      .map((r) => ({
        itemId: (r.itemId || '').trim(),
        input: r.input,
        min: r.min ?? null,
        maxExclusive: r.maxExclusive ?? null,
        equals: (r.equals || '').trim(),
        mode: r.mode,
        note: (r.note || '').trim(),
      }))
      .sort((a, b) =>
        `${a.itemId}|${a.input}|${a.min ?? ''}|${a.maxExclusive ?? ''}|${a.equals}|${a.mode}`.localeCompare(
          `${b.itemId}|${b.input}|${b.min ?? ''}|${b.maxExclusive ?? ''}|${b.equals}|${b.mode}`
        )
      ),
  };

  return JSON.stringify(normalized);
}

export function arePointsCalculatorsEqual(
  a: PointsCalculatorV2,
  b: PointsCalculatorV2
): boolean {
  return canonicalizeCalculatorForDiff(a) === canonicalizeCalculatorForDiff(b);
}

/**
 * Parses and validates a workbook following the exact v1 Excel schema.
 */
export function parsePointsExcelWorkbook(
  wb: XLSX.WorkBook,
  existingCalculators: PointsCalculatorV2[] = [],
  validVisaCodes?: string[]
): PointsExcelImportResult {
  const errors: PointsExcelValidationIssue[] = [];
  const warnings: PointsExcelValidationIssue[] = [];

  const calcRows = readSheetWithHeaderCheck(
    wb,
    POINTS_EXCEL_SHEETS.CALCULATORS,
    true,
    errors
  );
  const sectionRows = readSheetWithHeaderCheck(
    wb,
    POINTS_EXCEL_SHEETS.SECTIONS,
    true,
    errors
  );
  const itemRows = readSheetWithHeaderCheck(
    wb,
    POINTS_EXCEL_SHEETS.ITEMS,
    true,
    errors
  );
  const ruleRows = readSheetWithHeaderCheck(
    wb,
    POINTS_EXCEL_SHEETS.RULES,
    true,
    errors
  );
  const switchRows = readSheetWithHeaderCheck(
    wb,
    POINTS_EXCEL_SHEETS.SWITCHES,
    false,
    errors
  );
  const periodRows = readSheetWithHeaderCheck(
    wb,
    POINTS_EXCEL_SHEETS.PERIODS,
    false,
    errors
  );
  const prereqRows = readSheetWithHeaderCheck(
    wb,
    POINTS_EXCEL_SHEETS.PREREQS,
    false,
    errors
  );
  const linkRows = readSheetWithHeaderCheck(
    wb,
    POINTS_EXCEL_SHEETS.LINKS,
    false,
    errors
  );
  const autoRuleRows = readSheetWithHeaderCheck(
    wb,
    POINTS_EXCEL_SHEETS.AUTO_RULES,
    false,
    errors
  );

  const calcMap = new Map<string, PointsCalculatorV2>();
  const nowIso = new Date().toISOString();

  // 1. Parse 계산기
  calcRows.forEach(({ rowNum, data }, idx) => {
    const id = asTrimmedString(data['계산기ID']);
    if (!id) {
      errors.push({
        level: 'error',
        sheet: POINTS_EXCEL_SHEETS.CALCULATORS,
        row: rowNum,
        message: '계산기ID가 비어 있습니다.',
      });
      return;
    }
    if (calcMap.has(id)) {
      errors.push({
        level: 'error',
        sheet: POINTS_EXCEL_SHEETS.CALCULATORS,
        row: rowNum,
        calculatorId: id,
        message: `계산기ID '${id}'가 중복되었습니다.`,
      });
      return;
    }

    const maxScoreRes = parseNullableNumber(data['만점']);
    if (maxScoreRes.invalid) {
      errors.push({
        level: 'error',
        sheet: POINTS_EXCEL_SHEETS.CALCULATORS,
        row: rowNum,
        calculatorId: id,
        message: `만점 값('${data['만점']}')이 숫자가 아닙니다.`,
      });
    }

    const orderRes = parseNullableNumber(data['순서']);
    if (orderRes.invalid) {
      errors.push({
        level: 'error',
        sheet: POINTS_EXCEL_SHEETS.CALCULATORS,
        row: rowNum,
        calculatorId: id,
        message: `순서 값('${data['순서']}')이 숫자가 아닙니다.`,
      });
    }

    const enabledRaw = asTrimmedString(data['사용여부']).toUpperCase();
    let enabled = true;
    if (enabledRaw === '' || enabledRaw === 'Y') {
      enabled = true;
    } else if (enabledRaw === 'N') {
      enabled = false;
    } else {
      errors.push({
        level: 'error',
        sheet: POINTS_EXCEL_SHEETS.CALCULATORS,
        row: rowNum,
        calculatorId: id,
        message: `사용여부 값('${data['사용여부']}')은 'Y', 'N' 또는 빈 칸이어야 합니다.`,
      });
    }

    calcMap.set(id, {
      id,
      visaCode: asTrimmedString(data['체류자격']),
      title: asTrimmedString(data['계산기이름']),
      taskScope: asTrimmedString(data['적용업무']),
      maxScore: maxScoreRes.value,
      passSummary: asTrimmedString(data['통과기준요약']),
      notice: asTrimmedString(data['안내문']),
      source: asTrimmedString(data['근거']),
      order: orderRes.value ?? idx + 1,
      enabled,
      sections: [],
      rules: [],
      switches: [],
      periods: [],
      prereqs: [],
      links: [],
      autoRules: [],
      updatedAt: nowIso,
    });
  });

  // Track per-calculator ID sets & maps for validation
  const sectionMapByCalc = new Map<string, Map<string, PointsSectionV2>>();
  const itemIdsByCalc = new Map<string, Set<string>>();
  const ruleIdsByCalc = new Map<string, Set<string>>();
  const switchIdsByCalc = new Map<string, Set<string>>();
  const prereqIdsByCalc = new Map<string, Set<string>>();

  for (const calcId of calcMap.keys()) {
    sectionMapByCalc.set(calcId, new Map());
    itemIdsByCalc.set(calcId, new Set());
    ruleIdsByCalc.set(calcId, new Set());
    switchIdsByCalc.set(calcId, new Set());
    prereqIdsByCalc.set(calcId, new Set());
  }

  // 2. Parse 스위치 (parsed before 통과조건/체류기간 so when-expression validation can reference switch IDs)
  switchRows.forEach(({ rowNum, data }) => {
    const calcId = asTrimmedString(data['계산기ID']);
    const calc = calcMap.get(calcId);
    if (!calc) {
      errors.push({
        level: 'error',
        sheet: POINTS_EXCEL_SHEETS.SWITCHES,
        row: rowNum,
        calculatorId: calcId || undefined,
        message: `계산기ID '${calcId}'가 계산기 시트에 없습니다.`,
      });
      return;
    }

    const switchId = asTrimmedString(data['스위치ID']);
    if (!switchId) {
      errors.push({
        level: 'error',
        sheet: POINTS_EXCEL_SHEETS.SWITCHES,
        row: rowNum,
        calculatorId: calcId,
        message: '스위치ID가 비어 있습니다.',
      });
      return;
    }

    const idSet = switchIdsByCalc.get(calcId)!;
    if (idSet.has(switchId)) {
      errors.push({
        level: 'error',
        sheet: POINTS_EXCEL_SHEETS.SWITCHES,
        row: rowNum,
        calculatorId: calcId,
        message: `스위치ID '${switchId}'가 계산기 '${calcId}' 내에서 중복되었습니다.`,
      });
      return;
    }
    idSet.add(switchId);

    const sw: PointsSwitchV2 = {
      id: switchId,
      name: asTrimmedString(data['스위치이름']),
      description: asTrimmedString(data['설명']),
      source: asTrimmedString(data['근거']),
    };
    calc.switches.push(sw);
  });

  // 3. Parse 구역
  const sectionParentChecks: Array<{
    calcId: string;
    sectionId: string;
    parentId: string;
    rowNum: number;
  }> = [];

  sectionRows.forEach(({ rowNum, data }, idx) => {
    const calcId = asTrimmedString(data['계산기ID']);
    const calc = calcMap.get(calcId);
    if (!calc) {
      errors.push({
        level: 'error',
        sheet: POINTS_EXCEL_SHEETS.SECTIONS,
        row: rowNum,
        calculatorId: calcId || undefined,
        message: `계산기ID '${calcId}'가 계산기 시트에 없습니다.`,
      });
      return;
    }

    const secId = asTrimmedString(data['묶음ID']);
    if (!secId) {
      errors.push({
        level: 'error',
        sheet: POINTS_EXCEL_SHEETS.SECTIONS,
        row: rowNum,
        calculatorId: calcId,
        message: '묶음ID가 비어 있습니다.',
      });
      return;
    }

    const secMap = sectionMapByCalc.get(calcId)!;
    if (secMap.has(secId)) {
      errors.push({
        level: 'error',
        sheet: POINTS_EXCEL_SHEETS.SECTIONS,
        row: rowNum,
        calculatorId: calcId,
        message: `묶음ID '${secId}'가 계산기 '${calcId}' 내에서 중복되었습니다.`,
      });
      return;
    }

    const kindRaw = asTrimmedString(data['종류']);
    if (!VALID_SECTION_KINDS.has(kindRaw)) {
      errors.push({
        level: 'error',
        sheet: POINTS_EXCEL_SHEETS.SECTIONS,
        row: rowNum,
        calculatorId: calcId,
        message: `구역 종류 '${kindRaw}'는 허용되지 않습니다. (허용: 기본, 필수, 선택, 가점, 감점)`,
      });
    }

    const selectModeRaw = asTrimmedString(data['선택방식']);
    if (!VALID_SELECT_MODES.has(selectModeRaw)) {
      errors.push({
        level: 'error',
        sheet: POINTS_EXCEL_SHEETS.SECTIONS,
        row: rowNum,
        calculatorId: calcId,
        message: `선택방식 '${selectModeRaw}'는 허용되지 않습니다. (허용: 하나만, 여러개, 건수)`,
      });
    }

    const capRes = parseNullableNumber(data['상한점수']);
    if (capRes.invalid) {
      errors.push({
        level: 'error',
        sheet: POINTS_EXCEL_SHEETS.SECTIONS,
        row: rowNum,
        calculatorId: calcId,
        message: `상한점수('${data['상한점수']}')가 숫자가 아닙니다.`,
      });
    }

    const orderRes = parseNullableNumber(data['순서']);
    if (orderRes.invalid) {
      errors.push({
        level: 'error',
        sheet: POINTS_EXCEL_SHEETS.SECTIONS,
        row: rowNum,
        calculatorId: calcId,
        message: `순서('${data['순서']}')가 숫자가 아닙니다.`,
      });
    }

    const parentId = asTrimmedString(data['상위묶음ID']);
    const section: PointsSectionV2 = {
      id: secId,
      parentId,
      name: asTrimmedString(data['묶음이름']),
      kind: (VALID_SECTION_KINDS.has(kindRaw) ? kindRaw : '기본') as PointsSectionKind,
      cap: capRes.value,
      selectMode: (VALID_SELECT_MODES.has(selectModeRaw)
        ? selectModeRaw
        : '하나만') as PointsSelectMode,
      description: asTrimmedString(data['설명']),
      source: asTrimmedString(data['근거']),
      order: orderRes.value ?? idx + 1,
      items: [],
    };

    secMap.set(secId, section);
    calc.sections.push(section);

    if (parentId) {
      sectionParentChecks.push({ calcId, sectionId: secId, parentId, rowNum });
    }
  });

  // Check 상위묶음ID existence & cycles
  for (const check of sectionParentChecks) {
    const secMap = sectionMapByCalc.get(check.calcId)!;
    if (!secMap.has(check.parentId)) {
      errors.push({
        level: 'error',
        sheet: POINTS_EXCEL_SHEETS.SECTIONS,
        row: check.rowNum,
        calculatorId: check.calcId,
        message: `묶음 '${check.sectionId}'의 상위묶음ID '${check.parentId}'가 해당 계산기 구역에 없습니다.`,
      });
    }
  }

  for (const [calcId, secMap] of sectionMapByCalc.entries()) {
    for (const sec of secMap.values()) {
      const visited = new Set<string>([sec.id]);
      let currParent = sec.parentId;
      while (currParent) {
        if (visited.has(currParent)) {
          errors.push({
            level: 'error',
            sheet: POINTS_EXCEL_SHEETS.SECTIONS,
            calculatorId: calcId,
            message: `묶음 '${sec.id}'의 상위묶음ID 체인에 순환 참조가 있습니다. (${currParent})`,
          });
          break;
        }
        visited.add(currParent);
        currParent = secMap.get(currParent)?.parentId || '';
      }
    }
  }

  // 4. Parse 항목
  let totalEstimatedCount = 0;
  let totalUnverifiedCount = 0;

  itemRows.forEach(({ rowNum, data }, idx) => {
    const calcId = asTrimmedString(data['계산기ID']);
    const calc = calcMap.get(calcId);
    if (!calc) {
      errors.push({
        level: 'error',
        sheet: POINTS_EXCEL_SHEETS.ITEMS,
        row: rowNum,
        calculatorId: calcId || undefined,
        message: `계산기ID '${calcId}'가 계산기 시트에 없습니다.`,
      });
      return;
    }

    const secId = asTrimmedString(data['묶음ID']);
    const secMap = sectionMapByCalc.get(calcId)!;
    const section = secMap.get(secId);
    if (!section) {
      errors.push({
        level: 'error',
        sheet: POINTS_EXCEL_SHEETS.ITEMS,
        row: rowNum,
        calculatorId: calcId,
        message: `항목의 묶음ID '${secId}'가 계산기 '${calcId}'의 구역 시트에 없습니다.`,
      });
      return;
    }

    const itemId = asTrimmedString(data['항목ID']);
    if (!itemId) {
      errors.push({
        level: 'error',
        sheet: POINTS_EXCEL_SHEETS.ITEMS,
        row: rowNum,
        calculatorId: calcId,
        message: '항목ID가 비어 있습니다.',
      });
      return;
    }

    const itemIds = itemIdsByCalc.get(calcId)!;
    if (itemIds.has(itemId)) {
      errors.push({
        level: 'error',
        sheet: POINTS_EXCEL_SHEETS.ITEMS,
        row: rowNum,
        calculatorId: calcId,
        message: `항목ID '${itemId}'가 계산기 '${calcId}' 내에서 중복되었습니다.`,
      });
      return;
    }
    itemIds.add(itemId);

    const statusRaw = asTrimmedString(data['확인상태']);
    if (!VALID_VERIFY_STATUSES.has(statusRaw)) {
      errors.push({
        level: 'error',
        sheet: POINTS_EXCEL_SHEETS.ITEMS,
        row: rowNum,
        calculatorId: calcId,
        message: `확인상태 '${statusRaw}'는 허용되지 않습니다. (허용: 확정, 추정, 미확인)`,
      });
    }
    const status = (VALID_VERIFY_STATUSES.has(statusRaw)
      ? statusRaw
      : '확정') as PointsVerifyStatus;

    const pointsRes = parseNullableNumber(data['점수']);
    if (pointsRes.invalid) {
      errors.push({
        level: 'error',
        sheet: POINTS_EXCEL_SHEETS.ITEMS,
        row: rowNum,
        calculatorId: calcId,
        message: `점수('${data['점수']}')가 숫자가 아닙니다.`,
      });
    }
    if (status !== '미확인' && pointsRes.value === null && !pointsRes.invalid) {
      errors.push({
        level: 'error',
        sheet: POINTS_EXCEL_SHEETS.ITEMS,
        row: rowNum,
        calculatorId: calcId,
        message: `항목 '${itemId}'의 확인상태가 '${status}'이지만 점수가 비어 있습니다.`,
      });
    }

    const maxCountRes = parseNullableNumber(data['최대건수']);
    if (maxCountRes.invalid) {
      errors.push({
        level: 'error',
        sheet: POINTS_EXCEL_SHEETS.ITEMS,
        row: rowNum,
        calculatorId: calcId,
        message: `최대건수('${data['최대건수']}')가 숫자가 아닙니다.`,
      });
    }

    const orderRes = parseNullableNumber(data['순서']);
    if (orderRes.invalid) {
      errors.push({
        level: 'error',
        sheet: POINTS_EXCEL_SHEETS.ITEMS,
        row: rowNum,
        calculatorId: calcId,
        message: `순서('${data['순서']}')가 숫자가 아닙니다.`,
      });
    }

    // Warning: 감점 구역인데 양수 점수
    if (section.kind === '감점' && pointsRes.value !== null && pointsRes.value > 0) {
      warnings.push({
        level: 'warning',
        sheet: POINTS_EXCEL_SHEETS.ITEMS,
        row: rowNum,
        calculatorId: calcId,
        message: `감점 구역('${section.name}')의 항목 '${asTrimmedString(data['항목이름']) || itemId}' 점수가 양수(+${pointsRes.value})입니다.`,
      });
    }

    if (status === '추정') totalEstimatedCount++;
    if (status === '미확인') totalUnverifiedCount++;

    const item: PointsItemV2 = {
      id: itemId,
      name: asTrimmedString(data['항목이름']),
      points: pointsRes.value,
      maxCount: maxCountRes.value,
      note: asTrimmedString(data['기준비고']),
      source: asTrimmedString(data['근거']),
      status,
      statusReason: asTrimmedString(data['확인사유']),
      order: orderRes.value ?? idx + 1,
    };

    section.items.push(item);
  });

  // 5. Parse 통과조건
  ruleRows.forEach(({ rowNum, data }) => {
    const calcId = asTrimmedString(data['계산기ID']);
    const calc = calcMap.get(calcId);
    if (!calc) {
      errors.push({
        level: 'error',
        sheet: POINTS_EXCEL_SHEETS.RULES,
        row: rowNum,
        calculatorId: calcId || undefined,
        message: `계산기ID '${calcId}'가 계산기 시트에 없습니다.`,
      });
      return;
    }

    const ruleId = asTrimmedString(data['조건ID']);
    if (!ruleId) {
      errors.push({
        level: 'error',
        sheet: POINTS_EXCEL_SHEETS.RULES,
        row: rowNum,
        calculatorId: calcId,
        message: '조건ID가 비어 있습니다.',
      });
      return;
    }

    const ruleIds = ruleIdsByCalc.get(calcId)!;
    if (ruleIds.has(ruleId)) {
      errors.push({
        level: 'error',
        sheet: POINTS_EXCEL_SHEETS.RULES,
        row: rowNum,
        calculatorId: calcId,
        message: `조건ID '${ruleId}'가 계산기 '${calcId}' 내에서 중복되었습니다.`,
      });
      return;
    }
    ruleIds.add(ruleId);

    const kindRaw = asTrimmedString(data['조건종류']);
    if (!VALID_RULE_KINDS.has(kindRaw)) {
      errors.push({
        level: 'error',
        sheet: POINTS_EXCEL_SHEETS.RULES,
        row: rowNum,
        calculatorId: calcId,
        message: `조건종류 '${kindRaw}'는 허용되지 않습니다. (허용: 총점이상, 묶음이상, 필수개수)`,
      });
    }
    const kind = (VALID_RULE_KINDS.has(kindRaw) ? kindRaw : '총점이상') as PointsRuleV2['kind'];

    const targetSectionId = asTrimmedString(data['대상묶음ID']);
    const secMap = sectionMapByCalc.get(calcId)!;
    if (kind === '총점이상') {
      if (targetSectionId && !secMap.has(targetSectionId)) {
        errors.push({
          level: 'error',
          sheet: POINTS_EXCEL_SHEETS.RULES,
          row: rowNum,
          calculatorId: calcId,
          message: `통과조건 '${ruleId}'의 대상묶음ID '${targetSectionId}'가 구역 시트에 없습니다.`,
        });
      }
    } else if (!targetSectionId || !secMap.has(targetSectionId)) {
      errors.push({
        level: 'error',
        sheet: POINTS_EXCEL_SHEETS.RULES,
        row: rowNum,
        calculatorId: calcId,
        message: `통과조건 '${ruleId}'(${kind})의 대상묶음ID '${targetSectionId}'가 구역 시트에 없습니다.`,
      });
    }

    const valRes = parseNullableNumber(data['기준값']);
    if (valRes.invalid || valRes.value === null) {
      errors.push({
        level: 'error',
        sheet: POINTS_EXCEL_SHEETS.RULES,
        row: rowNum,
        calculatorId: calcId,
        message: `통과조건 '${ruleId}'의 기준값('${data['기준값']}')이 올바른 숫자가 아닙니다.`,
      });
    }

    const when = asTrimmedString(data['적용조건']);
    validateWhenExpression(
      when,
      switchIdsByCalc.get(calcId)!,
      POINTS_EXCEL_SHEETS.RULES,
      rowNum,
      calcId,
      errors
    );

    calc.rules.push({
      id: ruleId,
      kind,
      targetSectionId,
      value: valRes.value ?? 0,
      when,
      orGroup: asTrimmedString(data['택일그룹']),
      branch: asTrimmedString(data['분기']),
      description: asTrimmedString(data['설명']),
      source: asTrimmedString(data['근거']),
    });
  });

  // 6. Parse 체류기간
  periodRows.forEach(({ rowNum, data }, idx) => {
    const calcId = asTrimmedString(data['계산기ID']);
    const calc = calcMap.get(calcId);
    if (!calc) {
      errors.push({
        level: 'error',
        sheet: POINTS_EXCEL_SHEETS.PERIODS,
        row: rowNum,
        calculatorId: calcId || undefined,
        message: `계산기ID '${calcId}'가 계산기 시트에 없습니다.`,
      });
      return;
    }

    const orderRes = parseNullableNumber(data['순서']);
    if (orderRes.invalid) {
      errors.push({
        level: 'error',
        sheet: POINTS_EXCEL_SHEETS.PERIODS,
        row: rowNum,
        calculatorId: calcId,
        message: `체류기간 순서('${data['순서']}')가 숫자가 아닙니다.`,
      });
    }

    const minTotalRes = parseNullableNumber(data['총점이상']);
    if (minTotalRes.invalid) {
      errors.push({
        level: 'error',
        sheet: POINTS_EXCEL_SHEETS.PERIODS,
        row: rowNum,
        calculatorId: calcId,
        message: `총점이상('${data['총점이상']}')이 숫자가 아닙니다.`,
      });
    }

    const maxTotalRes = parseNullableNumber(data['총점이하']);
    if (maxTotalRes.invalid) {
      errors.push({
        level: 'error',
        sheet: POINTS_EXCEL_SHEETS.PERIODS,
        row: rowNum,
        calculatorId: calcId,
        message: `총점이하('${data['총점이하']}')가 숫자가 아닙니다.`,
      });
    }

    const orSectionId = asTrimmedString(data['또는묶음ID']);
    const secMap = sectionMapByCalc.get(calcId)!;
    if (orSectionId && !secMap.has(orSectionId)) {
      errors.push({
        level: 'error',
        sheet: POINTS_EXCEL_SHEETS.PERIODS,
        row: rowNum,
        calculatorId: calcId,
        message: `체류기간 행의 또는묶음ID '${orSectionId}'가 구역 시트에 없습니다.`,
      });
    }

    const orSectionMinRes = parseNullableNumber(data['또는묶음점수이상']);
    if (orSectionMinRes.invalid) {
      errors.push({
        level: 'error',
        sheet: POINTS_EXCEL_SHEETS.PERIODS,
        row: rowNum,
        calculatorId: calcId,
        message: `또는묶음점수이상('${data['또는묶음점수이상']}')이 숫자가 아닙니다.`,
      });
    }

    const when = asTrimmedString(data['적용조건']);
    validateWhenExpression(
      when,
      switchIdsByCalc.get(calcId)!,
      POINTS_EXCEL_SHEETS.PERIODS,
      rowNum,
      calcId,
      errors
    );

    calc.periods.push({
      order: orderRes.value ?? idx + 1,
      stage: asTrimmedString(data['단계']),
      when,
      minTotal: minTotalRes.value,
      maxTotal: maxTotalRes.value,
      orSectionId,
      orSectionMin: orSectionMinRes.value,
      period: asTrimmedString(data['허가기간']),
      note: asTrimmedString(data['비고']),
      source: asTrimmedString(data['근거']),
    });
  });

  // 7. Parse 기본요건
  prereqRows.forEach(({ rowNum, data }) => {
    const calcId = asTrimmedString(data['계산기ID']);
    const calc = calcMap.get(calcId);
    if (!calc) {
      errors.push({
        level: 'error',
        sheet: POINTS_EXCEL_SHEETS.PREREQS,
        row: rowNum,
        calculatorId: calcId || undefined,
        message: `계산기ID '${calcId}'가 계산기 시트에 없습니다.`,
      });
      return;
    }

    const prereqId = asTrimmedString(data['요건ID']);
    if (!prereqId) {
      errors.push({
        level: 'error',
        sheet: POINTS_EXCEL_SHEETS.PREREQS,
        row: rowNum,
        calculatorId: calcId,
        message: '요건ID가 비어 있습니다.',
      });
      return;
    }

    const prIds = prereqIdsByCalc.get(calcId)!;
    if (prIds.has(prereqId)) {
      errors.push({
        level: 'error',
        sheet: POINTS_EXCEL_SHEETS.PREREQS,
        row: rowNum,
        calculatorId: calcId,
        message: `요건ID '${prereqId}'가 계산기 '${calcId}' 내에서 중복되었습니다.`,
      });
      return;
    }
    prIds.add(prereqId);

    const kindRaw = asTrimmedString(data['구분']);
    if (!VALID_PREREQ_KINDS.has(kindRaw)) {
      errors.push({
        level: 'error',
        sheet: POINTS_EXCEL_SHEETS.PREREQS,
        row: rowNum,
        calculatorId: calcId,
        message: `기본요건 구분 '${kindRaw}'는 허용되지 않습니다. (허용: 기본요건, 제외대상, 점수제면제)`,
      });
    }

    calc.prereqs.push({
      id: prereqId,
      kind: (VALID_PREREQ_KINDS.has(kindRaw) ? kindRaw : '기본요건') as PointsPrereqV2['kind'],
      text: asTrimmedString(data['내용']),
      source: asTrimmedString(data['근거']),
    });
  });

  // 8. Parse 연결 (optional)
  const normalizedValidVisaSet =
    validVisaCodes && validVisaCodes.length > 0
      ? new Set(validVisaCodes.map((c) => c.trim().toUpperCase().replace(/\s+/g, '')).filter(Boolean))
      : null;

  linkRows.forEach(({ rowNum, data }) => {
    const calcId = asTrimmedString(data['계산기ID']);
    const calc = calcMap.get(calcId);
    if (!calc) {
      errors.push({
        level: 'error',
        sheet: POINTS_EXCEL_SHEETS.LINKS,
        row: rowNum,
        calculatorId: calcId || undefined,
        message: `계산기ID '${calcId}'가 계산기 시트에 없습니다.`,
      });
      return;
    }

    const visaCode = asTrimmedString(data['체류자격']);
    const taskKeyword = asTrimmedString(data['업무포함문구']);
    const switchOn = asTrimmedString(data['켤스위치']);
    const note = asTrimmedString(data['비고']);

    if (switchOn && !switchIdsByCalc.get(calcId)!.has(switchOn)) {
      errors.push({
        level: 'error',
        sheet: POINTS_EXCEL_SHEETS.LINKS,
        row: rowNum,
        calculatorId: calcId,
        message: `켤스위치 '${switchOn}'가 계산기 '${calcId}'의 스위치 시트에 없습니다.`,
      });
    }

    if (visaCode && normalizedValidVisaSet) {
      const normalizedVisa = visaCode.toUpperCase().replace(/\s+/g, '');
      if (!normalizedValidVisaSet.has(normalizedVisa)) {
        warnings.push({
          level: 'warning',
          sheet: POINTS_EXCEL_SHEETS.LINKS,
          row: rowNum,
          calculatorId: calcId,
          message: `연결 시트의 체류자격 '${visaCode}'가 체류자격 설정 목록에 없습니다.`,
        });
      }
    }

    const linkItem: PointsLinkV2 = {
      visaCode,
      taskKeyword,
      switchOn,
      note,
    };
    calc.links = calc.links || [];
    calc.links.push(linkItem);
  });

  // 9. Parse 자동선택 (optional)
  autoRuleRows.forEach(({ rowNum, data }) => {
    const calcId = asTrimmedString(data['계산기ID']);
    const calc = calcMap.get(calcId);
    if (!calc) {
      errors.push({
        level: 'error',
        sheet: POINTS_EXCEL_SHEETS.AUTO_RULES,
        row: rowNum,
        calculatorId: calcId || undefined,
        message: `계산기ID '${calcId}'가 계산기 시트에 없습니다.`,
      });
      return;
    }

    const itemId = asTrimmedString(data['항목ID']);
    if (!itemId || !itemIdsByCalc.get(calcId)!.has(itemId)) {
      errors.push({
        level: 'error',
        sheet: POINTS_EXCEL_SHEETS.AUTO_RULES,
        row: rowNum,
        calculatorId: calcId,
        message: `항목ID '${itemId}'가 계산기 '${calcId}'의 항목 시트에 없습니다.`,
      });
    }

    const inputRaw = asTrimmedString(data['입력값']);
    if (!VALID_AUTO_INPUTS.has(inputRaw)) {
      errors.push({
        level: 'error',
        sheet: POINTS_EXCEL_SHEETS.AUTO_RULES,
        row: rowNum,
        calculatorId: calcId,
        message: `입력값 '${inputRaw}'는 허용되지 않습니다. (허용: 나이, 학력, TOPIK, KIIP, 연소득, 현근무기간, 국내체류기간, 운전면허)`,
      });
    }

    const modeRaw = asTrimmedString(data['방식']);
    if (!VALID_AUTO_MODES.has(modeRaw)) {
      errors.push({
        level: 'error',
        sheet: POINTS_EXCEL_SHEETS.AUTO_RULES,
        row: rowNum,
        calculatorId: calcId,
        message: `방식 '${modeRaw}'는 허용되지 않습니다. (허용: 자동, 후보)`,
      });
    }

    const minRes = parseNullableNumber(data['최소']);
    if (minRes.invalid) {
      errors.push({
        level: 'error',
        sheet: POINTS_EXCEL_SHEETS.AUTO_RULES,
        row: rowNum,
        calculatorId: calcId,
        message: `최소('${data['최소']}')가 숫자가 아닙니다.`,
      });
    }

    const maxRes = parseNullableNumber(data['미만']);
    if (maxRes.invalid) {
      errors.push({
        level: 'error',
        sheet: POINTS_EXCEL_SHEETS.AUTO_RULES,
        row: rowNum,
        calculatorId: calcId,
        message: `미만('${data['미만']}')이 숫자가 아닙니다.`,
      });
    }

    const ruleItem: PointsAutoRuleV2 = {
      itemId,
      input: (VALID_AUTO_INPUTS.has(inputRaw) ? inputRaw : '나이') as PointsAutoInput,
      min: minRes.value,
      maxExclusive: maxRes.value,
      equals: asTrimmedString(data['일치값']),
      mode: (VALID_AUTO_MODES.has(modeRaw) ? modeRaw : '자동') as PointsAutoRuleV2['mode'],
      note: asTrimmedString(data['비고']),
    };
    calc.autoRules = calc.autoRules || [];
    calc.autoRules.push(ruleItem);
  });

  // Sort nested arrays deterministically
  const calculators = Array.from(calcMap.values())
    .map((calc) => ({
      ...calc,
      sections: [...calc.sections]
        .sort((a, b) => a.order - b.order)
        .map((s) => ({
          ...s,
          items: [...s.items].sort((a, b) => a.order - b.order),
        })),
      periods: [...calc.periods].sort((a, b) => a.order - b.order),
    }))
    .sort((a, b) => a.order - b.order);

  // Add summary warnings for 추정 / 미확인 counts
  if (totalEstimatedCount > 0) {
    warnings.push({
      level: 'warning',
      sheet: POINTS_EXCEL_SHEETS.ITEMS,
      message: `확인상태 '추정' 항목이 총 ${totalEstimatedCount}개 포함되어 있습니다. (계산 화면에 '확인 필요' 배지로 표시됨)`,
    });
  }
  if (totalUnverifiedCount > 0) {
    warnings.push({
      level: 'warning',
      sheet: POINTS_EXCEL_SHEETS.ITEMS,
      message: `확인상태 '미확인' 항목이 총 ${totalUnverifiedCount}개 포함되어 있습니다. (계산 화면에서 비활성화됨)`,
    });
  }

  const existingById = new Map<string, PointsCalculatorV2>();
  existingCalculators.forEach((c) => existingById.set(c.id, c));

  const previews: PointsImportPreviewItem[] = calculators.map((calc) => {
    const existing = existingById.get(calc.id);
    const diffStatus: PointsCalculatorDiffStatus = !existing
      ? 'new'
      : arePointsCalculatorsEqual(existing, calc)
      ? 'unchanged'
      : 'changed';

    let itemCount = 0;
    let estimatedCount = 0;
    let unverifiedCount = 0;
    for (const sec of calc.sections) {
      for (const it of sec.items) {
        itemCount++;
        if (it.status === '추정') estimatedCount++;
        if (it.status === '미확인') unverifiedCount++;
      }
    }

    const calcErrorCount = errors.filter((e) => e.calculatorId === calc.id).length;
    const calcWarningCount = warnings.filter((w) => w.calculatorId === calc.id).length;

    return {
      calculator: calc,
      diffStatus,
      sectionCount: calc.sections.length,
      itemCount,
      ruleCount: calc.rules.length,
      estimatedCount,
      unverifiedCount,
      errorCount: calcErrorCount,
      warningCount: calcWarningCount,
    };
  });

  return {
    calculators,
    previews,
    errors,
    warnings,
    totalEstimatedCount,
    totalUnverifiedCount,
    hasErrors: errors.length > 0,
  };
}

export async function parsePointsExcelFile(
  file: File,
  existingCalculators: PointsCalculatorV2[] = [],
  validVisaCodes?: string[]
): Promise<PointsExcelImportResult> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  return parsePointsExcelWorkbook(wb, existingCalculators, validVisaCodes);
}

/**
 * Builds an Excel workbook in the exact v1 import/export format + 안내 sheet.
 * Re-importing the exported workbook yields 'unchanged' for all exported calculators.
 */
export function buildPointsExcelWorkbook(
  calculators: PointsCalculatorV2[]
): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  const sortedCalcs = [...calculators].sort((a, b) => a.order - b.order);

  // 안내 시트
  const guideRows = [
    { 시트: '계산기', 설명: '계산기 기본 정보. 사용여부는 Y 또는 N (빈 칸은 Y).' },
    { 시트: '구역', 설명: '점수 묶음(상위묶음ID로 계층 구성). 종류: 기본/필수/선택/가점/감점, 선택방식: 하나만/여러개/건수.' },
    { 시트: '항목', 설명: '묶음 안의 세부 선택 항목. 감점은 음수. 확인상태: 확정/추정/미확인(미확인은 점수 빈 칸 허용).' },
    { 시트: '통과조건', 설명: '합격 판정 조건. 조건종류: 총점이상/묶음이상/필수개수. 적용조건: 빈 칸, 스위치켬:ID, 스위치끔:ID. 택일그룹·분기로 OR 조건 구성.' },
    { 시트: '스위치', 설명: '조건부 통과조건·체류기간을 제어하는 상단 토글 스위치.' },
    { 시트: '체류기간', 설명: '순서대로 처음 맞는 행의 허가기간 적용. 총점 범위 또는 특정 묶음 점수 이상 조건 지원.' },
    { 시트: '기본요건', 설명: '하단 참고 체크리스트(점수 무관). 구분: 기본요건/제외대상/점수제면제.' },
    { 시트: '연결', 설명: '(선택) 업무·체류자격별 계산기 연결 규칙. 체류자격은 정확히 일치(상위자격 폴백 없음), 업무포함문구 비면 전체 업무.' },
    { 시트: '자동선택', 설명: '(선택) 고객·구직자 입력값으로 항목 자동 선택/후보 안내 규칙. (참고)로 시작하는 열은 가져오기 시 무시됩니다.' },
    { 시트: '참고', 설명: '안내·검산예시 시트는 가져오기 시 무시됩니다. 내보낸 파일을 수정 후 다시 가져오면 파일에 포함된 계산기만 덮어씁니다.' },
  ];
  const guideSheet = XLSX.utils.json_to_sheet(guideRows);
  guideSheet['!cols'] = [{ wch: 14 }, { wch: 95 }];
  XLSX.utils.book_append_sheet(wb, guideSheet, POINTS_EXCEL_SHEETS.GUIDE);

  const calcSheetRows: Record<string, unknown>[] = [];
  const sectionSheetRows: Record<string, unknown>[] = [];
  const itemSheetRows: Record<string, unknown>[] = [];
  const ruleSheetRows: Record<string, unknown>[] = [];
  const switchSheetRows: Record<string, unknown>[] = [];
  const periodSheetRows: Record<string, unknown>[] = [];
  const prereqSheetRows: Record<string, unknown>[] = [];
  const linkSheetRows: Record<string, unknown>[] = [];
  const autoRuleSheetRows: Record<string, unknown>[] = [];

  for (const calc of sortedCalcs) {
    calcSheetRows.push({
      계산기ID: calc.id,
      체류자격: calc.visaCode || '',
      계산기이름: calc.title || '',
      적용업무: calc.taskScope || '',
      만점: calc.maxScore ?? '',
      통과기준요약: calc.passSummary || '',
      안내문: calc.notice || '',
      근거: calc.source || '',
      순서: calc.order ?? '',
      사용여부: calc.enabled ? 'Y' : 'N',
    });

    const sortedSections = [...(calc.sections || [])].sort((a, b) => a.order - b.order);
    for (const sec of sortedSections) {
      sectionSheetRows.push({
        계산기ID: calc.id,
        묶음ID: sec.id,
        상위묶음ID: sec.parentId || '',
        묶음이름: sec.name || '',
        종류: sec.kind,
        상한점수: sec.cap ?? '',
        선택방식: sec.selectMode,
        설명: sec.description || '',
        근거: sec.source || '',
        순서: sec.order ?? '',
      });

      const sortedItems = [...(sec.items || [])].sort((a, b) => a.order - b.order);
      for (const item of sortedItems) {
        itemSheetRows.push({
          계산기ID: calc.id,
          묶음ID: sec.id,
          항목ID: item.id,
          항목이름: item.name || '',
          점수: item.points ?? '',
          최대건수: item.maxCount ?? '',
          기준비고: item.note || '',
          근거: item.source || '',
          확인상태: item.status,
          확인사유: item.statusReason || '',
          순서: item.order ?? '',
        });
      }
    }

    for (const rule of calc.rules || []) {
      ruleSheetRows.push({
        계산기ID: calc.id,
        조건ID: rule.id,
        조건종류: rule.kind,
        대상묶음ID: rule.targetSectionId || '',
        기준값: rule.value,
        적용조건: rule.when || '',
        택일그룹: rule.orGroup || '',
        분기: rule.branch || '',
        설명: rule.description || '',
        근거: rule.source || '',
      });
    }

    for (const sw of calc.switches || []) {
      switchSheetRows.push({
        계산기ID: calc.id,
        스위치ID: sw.id,
        스위치이름: sw.name || '',
        설명: sw.description || '',
        근거: sw.source || '',
      });
    }

    const sortedPeriods = [...(calc.periods || [])].sort((a, b) => a.order - b.order);
    for (const p of sortedPeriods) {
      periodSheetRows.push({
        계산기ID: calc.id,
        순서: p.order ?? '',
        단계: p.stage || '',
        적용조건: p.when || '',
        총점이상: p.minTotal ?? '',
        총점이하: p.maxTotal ?? '',
        또는묶음ID: p.orSectionId || '',
        또는묶음점수이상: p.orSectionMin ?? '',
        허가기간: p.period || '',
        비고: p.note || '',
        근거: p.source || '',
      });
    }

    for (const pr of calc.prereqs || []) {
      prereqSheetRows.push({
        계산기ID: calc.id,
        요건ID: pr.id,
        구분: pr.kind,
        내용: pr.text || '',
        근거: pr.source || '',
      });
    }

    for (const lnk of calc.links || []) {
      linkSheetRows.push({
        계산기ID: calc.id,
        체류자격: lnk.visaCode || '',
        업무포함문구: lnk.taskKeyword || '',
        켤스위치: lnk.switchOn || '',
        비고: lnk.note || '',
      });
    }

    for (const ar of calc.autoRules || []) {
      autoRuleSheetRows.push({
        계산기ID: calc.id,
        항목ID: ar.itemId || '',
        입력값: ar.input || '',
        최소: ar.min ?? '',
        미만: ar.maxExclusive ?? '',
        일치값: ar.equals || '',
        방식: ar.mode || '자동',
        비고: ar.note || '',
      });
    }
  }

  const appendTypedSheet = (
    sheetName: keyof typeof POINTS_EXCEL_HEADERS,
    rows: Record<string, unknown>[]
  ) => {
    const headers = [...POINTS_EXCEL_HEADERS[sheetName]];
    const ws = XLSX.utils.json_to_sheet(rows, { header: headers });
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
  };

  appendTypedSheet(POINTS_EXCEL_SHEETS.CALCULATORS, calcSheetRows);
  appendTypedSheet(POINTS_EXCEL_SHEETS.SECTIONS, sectionSheetRows);
  appendTypedSheet(POINTS_EXCEL_SHEETS.ITEMS, itemSheetRows);
  appendTypedSheet(POINTS_EXCEL_SHEETS.RULES, ruleSheetRows);
  appendTypedSheet(POINTS_EXCEL_SHEETS.SWITCHES, switchSheetRows);
  appendTypedSheet(POINTS_EXCEL_SHEETS.PERIODS, periodSheetRows);
  appendTypedSheet(POINTS_EXCEL_SHEETS.PREREQS, prereqSheetRows);
  appendTypedSheet(POINTS_EXCEL_SHEETS.LINKS, linkSheetRows);
  appendTypedSheet(POINTS_EXCEL_SHEETS.AUTO_RULES, autoRuleSheetRows);

  return wb;
}

export function exportPointsCalculatorsToExcel(
  calculators: PointsCalculatorV2[],
  fileName?: string
): void {
  const wb = buildPointsExcelWorkbook(calculators);
  const now = new Date();
  const dateStr = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(
    now.getDate()
  ).padStart(2, '0')}`;
  XLSX.writeFile(wb, fileName || `NAMU_점수제계산기_내보내기_${dateStr}.xlsx`);
}

/**
 * Converts legacy PointsCalculatorItem[] (from localStorage or DEFAULT_POINTS_CALCULATORS)
 * into PointsCalculatorV2[] for preview or explicit one-time migration.
 */
export function convertLegacyCalculatorsToV2(
  legacyList: PointsCalculatorItem[]
): PointsCalculatorV2[] {
  return (legacyList || []).map((legacy, calcIdx) => {
    const sections: PointsSectionV2[] = (legacy.categories || []).map((cat, secIdx) => {
      const kind: PointsSectionKind =
        cat.type === 'bonus' ? '가점' : cat.type === 'deduction' ? '감점' : '기본';
      const selectMode: PointsSelectMode =
        cat.selectionType === 'multiple'
          ? '여러개'
          : cat.selectionType === 'single'
          ? '하나만'
          : cat.type === 'basic'
          ? '하나만'
          : '여러개';

      let cap: number | null =
        typeof cat.maxPoints === 'number' && Number.isFinite(cat.maxPoints)
          ? cat.maxPoints
          : null;
      if (cat.type === 'bonus' && cap === null && legacy.bonusLimit > 0) {
        cap = legacy.bonusLimit;
      }

      const items: PointsItemV2[] = (cat.items || []).map((it, itemIdx) => {
        const rawPts =
          typeof it.points === 'number' && Number.isFinite(it.points) ? it.points : 0;
        const normalizedPts = cat.type === 'deduction' ? -Math.abs(rawPts) : rawPts;
        return {
          id: it.id || `${cat.id}_item_${itemIdx + 1}`,
          name: it.name || '',
          points: normalizedPts,
          maxCount: null,
          note: it.description || '',
          source: '',
          status: '추정',
          statusReason: '기존 앱 기본값(매뉴얼 미대조)',
          order: (itemIdx + 1) * 10,
        };
      });

      return {
        id: cat.id || `${legacy.id}_sec_${secIdx + 1}`,
        parentId: '',
        name: cat.name || '',
        kind,
        cap,
        selectMode,
        description: cat.description || '',
        source: '',
        order: (secIdx + 1) * 10,
        items,
      };
    });

    const rules: PointsRuleV2[] = [];
    if (typeof legacy.passThreshold === 'number' && Number.isFinite(legacy.passThreshold)) {
      rules.push({
        id: `${legacy.id}_pass_total`,
        kind: '총점이상',
        targetSectionId: '',
        value: legacy.passThreshold,
        when: '',
        orGroup: '',
        branch: '',
        description: `총점 ${legacy.passThreshold}점 이상`,
        source: '',
      });
    }

    return {
      id: legacy.id || `legacy_${calcIdx + 1}`,
      visaCode: legacy.visaCode || '',
      title: legacy.title || '',
      taskScope: legacy.description || '',
      maxScore:
        typeof legacy.maxScore === 'number' && Number.isFinite(legacy.maxScore)
          ? legacy.maxScore
          : null,
      passSummary:
        typeof legacy.passThreshold === 'number'
          ? `총점 ${legacy.passThreshold}점 이상`
          : '',
      notice: legacy.notice || '',
      source: '기존 앱 기본값(매뉴얼 미대조)',
      order: calcIdx + 1,
      enabled: true,
      sections,
      rules,
      switches: [],
      periods: [],
      prereqs: [],
      links: [],
      autoRules: [],
      updatedAt: legacy.updatedAt || new Date().toISOString(),
      updatedBy: '',
    };
  });
}
