import {
  PointsAutoInput,
  PointsCalculatorV2,
  PointsItemV2,
  PointsSectionV2,
} from '../types';

export interface PointsAutoInputs {
  values: Partial<Record<PointsAutoInput, number | string>>;
  sources: Partial<Record<PointsAutoInput, string>>;
}

export interface PointsAutoMatchedItem {
  itemId: string;
  itemName: string;
  sectionId: string;
  sectionName: string;
  points: number;
  input: PointsAutoInput;
  source: string;
  note: string;
}

export interface PointsAutoBuildResult {
  selections: Record<string, number>;
  autoItems: PointsAutoMatchedItem[];
  candidateItems: PointsAutoMatchedItem[];
  missingInputs: PointsAutoInput[];
  inputs: PointsAutoInputs;
}

const NUMERIC_AUTO_INPUTS: ReadonlySet<PointsAutoInput> = new Set([
  '나이',
  'TOPIK',
  'KIIP',
  '연소득',
  '현근무기간',
  '국내체류기간',
]);

function parseYmdDate(raw: unknown): { year: number; month: number; day: number; label: string } | null {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim();
  if (!s) return null;

  let y: number;
  let m: number;
  let d: number;

  const sepMatch = s.match(/^(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})/);
  if (sepMatch) {
    y = Number(sepMatch[1]);
    m = Number(sepMatch[2]);
    d = Number(sepMatch[3]);
  } else {
    const compactMatch = s.match(/^(\d{4})(\d{2})(\d{2})$/);
    if (!compactMatch) return null;
    y = Number(compactMatch[1]);
    m = Number(compactMatch[2]);
    d = Number(compactMatch[3]);
  }

  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return null;
  if (y < 1900 || y > 2200 || m < 1 || m > 12 || d < 1 || d > 31) return null;

  const verify = new Date(y, m - 1, d);
  if (verify.getFullYear() !== y || verify.getMonth() !== m - 1 || verify.getDate() !== d) {
    return null;
  }

  const label = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return { year: y, month: m, day: d, label };
}

function calculateFullAge(
  birth: { year: number; month: number; day: number },
  today: Date
): number | null {
  const ty = today.getFullYear();
  const tm = today.getMonth() + 1;
  const td = today.getDate();

  let age = ty - birth.year;
  if (tm < birth.month || (tm === birth.month && td < birth.day)) {
    age -= 1;
  }
  if (!Number.isFinite(age) || age < 0 || age > 120) return null;
  return age;
}

function normalizeEducationLevel(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim().toLowerCase();
  if (!s) return null;
  if (s === 'high' || s === '고졸' || s === '고등학교') return '고졸';
  if (s === 'associate' || s === '전문학사' || s === '전문대졸') return '전문학사';
  if (s === 'bachelor' || s === '학사' || s === '대졸') return '학사';
  if (s === 'master' || s === '석사') return '석사';
  if (s === 'doctor' || s === 'phd' || s === '박사') return '박사';
  return null;
}

function parseLevelNumber(raw: unknown, min: number, max: number): number | null {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim();
  if (!s) return null;
  const match = s.match(/\d+/);
  if (!match) return null;
  const n = Number(match[0]);
  if (!Number.isInteger(n) || n < min || n > max) return null;
  return n;
}

function parseAnnualIncomeManwon(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 ? raw : null;
  }
  const s = String(raw)
    .trim()
    .replace(/만원$/i, '')
    .replace(/[,\s]/g, '');
  if (!s) return null;
  const n = Number(s);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n;
}

function parsePeriodYears(
  raw: unknown,
  today: Date
): { years: number; startLabel: string; endLabel: string } | null {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim();
  if (!s) return null;

  const parts = s.split('~').map((p) => p.trim());
  const startParsed = parseYmdDate(parts[0]);
  if (!startParsed) return null;

  const todayLabel = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(
    2,
    '0'
  )}-${String(today.getDate()).padStart(2, '0')}`;

  let endDate: Date;
  let endLabel: string;

  const rawEnd = (parts[1] || '').trim();
  if (!rawEnd || rawEnd === '현재' || rawEnd === '재직중' || rawEnd === '계속') {
    endDate = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    endLabel = rawEnd || todayLabel;
  } else {
    const endParsed = parseYmdDate(rawEnd);
    if (!endParsed) return null;
    endDate = new Date(endParsed.year, endParsed.month - 1, endParsed.day);
    endLabel = endParsed.label;
  }

  const startDate = new Date(startParsed.year, startParsed.month - 1, startParsed.day);
  const diffMs = endDate.getTime() - startDate.getTime();
  if (!Number.isFinite(diffMs) || diffMs < 0) return null;

  const years = diffMs / (365.25 * 24 * 60 * 60 * 1000);
  return {
    years,
    startLabel: startParsed.label,
    endLabel,
  };
}

function parseDriverLicense(raw: unknown): '있음' | null {
  if (raw === true) return '있음';
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim().toLowerCase();
  if (s === 'yes' || s === 'y' || s === '있음' || s === 'true') return '있음';
  return null;
}

/**
 * Collects auto-fill input values and human-readable source labels from taskForm and seekerForm.
 * Missing or malformed values are skipped safely without throwing.
 */
export function collectPointsAutoInputs(
  taskForm: Record<string, any> | null | undefined,
  seekerForm: Record<string, any> | null | undefined,
  today: Date = new Date()
): PointsAutoInputs {
  const values: Partial<Record<PointsAutoInput, number | string>> = {};
  const sources: Partial<Record<PointsAutoInput, string>> = {};

  // 1. 나이
  const rawBirth = taskForm?.customerBirthDate || seekerForm?.birthDate;
  const birthParsed = parseYmdDate(rawBirth);
  if (birthParsed) {
    const age = calculateFullAge(birthParsed, today);
    if (age !== null) {
      values['나이'] = age;
      sources['나이'] = `생년월일 ${birthParsed.label} → 만 ${age}세`;
    }
  }

  // 2. 학력
  const edu = normalizeEducationLevel(seekerForm?.educationLevel);
  if (edu) {
    values['학력'] = edu;
    sources['학력'] = `최종학력: ${edu}`;
  }

  // 3. TOPIK
  const topik = parseLevelNumber(seekerForm?.topikLevel, 1, 6);
  if (topik !== null) {
    values['TOPIK'] = topik;
    sources['TOPIK'] = `TOPIK ${topik}급`;
  }

  // 4. KIIP
  const kiip = parseLevelNumber(seekerForm?.kiipLevel, 1, 5);
  if (kiip !== null) {
    values['KIIP'] = kiip;
    sources['KIIP'] = `사회통합프로그램(KIIP) ${kiip}단계`;
  }

  // 5. 연소득 (만원 단위)
  const income = parseAnnualIncomeManwon(taskForm?.annualIncome || seekerForm?.annualIncome);
  if (income !== null) {
    values['연소득'] = income;
    sources['연소득'] = `연소득 ${income.toLocaleString('ko-KR')}만원`;
  }

  // 6. 현근무기간
  const workPeriod = parsePeriodYears(seekerForm?.workPeriod, today);
  if (workPeriod) {
    values['현근무기간'] = workPeriod.years;
    sources['현근무기간'] = `현 근무기간 ${workPeriod.startLabel} ~ ${workPeriod.endLabel} (약 ${workPeriod.years.toFixed(1)}년)`;
  }

  // 7. 국내체류기간
  const stayPeriod = parsePeriodYears(seekerForm?.residencePeriod, today);
  if (stayPeriod) {
    values['국내체류기간'] = stayPeriod.years;
    sources['국내체류기간'] = `국내 체류기간 ${stayPeriod.startLabel} ~ ${stayPeriod.endLabel} (약 ${stayPeriod.years.toFixed(1)}년)`;
  }

  // 8. 운전면허
  const license = parseDriverLicense(seekerForm?.hasDriverLicense);
  if (license) {
    values['운전면허'] = license;
    sources['운전면허'] = '운전면허: 있음';
  }

  return { values, sources };
}

/**
 * Evaluates calculator.autoRules against collected inputs and builds initial selections,
 * auto-selected item metadata, confirmation candidate items, and missing input names.
 */
export function buildAutoSelections(
  calculator: PointsCalculatorV2,
  inputs: PointsAutoInputs
): PointsAutoBuildResult {
  const selections: Record<string, number> = {};
  const autoItems: PointsAutoMatchedItem[] = [];
  const candidateItems: PointsAutoMatchedItem[] = [];
  const missingInputs: PointsAutoInput[] = [];
  const missingSeen = new Set<PointsAutoInput>();

  const itemLookup = new Map<string, { section: PointsSectionV2; item: PointsItemV2 }>();
  for (const sec of calculator.sections || []) {
    for (const item of sec.items || []) {
      itemLookup.set(item.id, { section: sec, item });
    }
  }

  const autoMatchedBySection = new Map<
    string,
    Array<{
      section: PointsSectionV2;
      item: PointsItemV2;
      input: PointsAutoInput;
      source: string;
      note: string;
      ruleOrder: number;
    }>
  >();

  const rawCandidates: Array<{
    section: PointsSectionV2;
    item: PointsItemV2;
    input: PointsAutoInput;
    source: string;
    note: string;
  }> = [];

  const rules = calculator.autoRules || [];
  rules.forEach((rule, ruleIdx) => {
    const val = inputs.values[rule.input];
    if (val === undefined) {
      if (!missingSeen.has(rule.input)) {
        missingSeen.add(rule.input);
        missingInputs.push(rule.input);
      }
      return;
    }

    const found = itemLookup.get(rule.itemId);
    if (!found) return;
    const { section, item } = found;
    if (item.status === '미확인' || item.points === null || item.points === undefined) {
      return;
    }

    let matched = false;
    if (NUMERIC_AUTO_INPUTS.has(rule.input)) {
      if (typeof val === 'number' && Number.isFinite(val)) {
        const hasRange = rule.min !== null || rule.maxExclusive !== null;
        if (hasRange) {
          const geMin = rule.min === null || val >= rule.min;
          const ltMax = rule.maxExclusive === null || val < rule.maxExclusive;
          matched = geMin && ltMax;
        } else if ((rule.equals || '').trim()) {
          matched = String(val) === rule.equals.trim();
        }
      }
    } else {
      const targetEq = (rule.equals || '').trim();
      if (targetEq && typeof val === 'string') {
        matched = val.trim() === targetEq;
      }
    }

    if (!matched) return;

    const source = inputs.sources[rule.input] || String(val);
    const note = (rule.note || '').trim();

    if (rule.mode === '자동') {
      // '건수' sections are not auto-selected
      if (section.selectMode === '건수') return;
      const list = autoMatchedBySection.get(section.id) || [];
      list.push({
        section,
        item,
        input: rule.input,
        source,
        note,
        ruleOrder: ruleIdx,
      });
      autoMatchedBySection.set(section.id, list);
    } else if (rule.mode === '후보') {
      rawCandidates.push({
        section,
        item,
        input: rule.input,
        source,
        note,
      });
    }
  });

  const autoSectionIds = new Set<string>();

  for (const [sectionId, entries] of autoMatchedBySection.entries()) {
    if (entries.length === 0) continue;
    const selectMode = entries[0].section.selectMode;

    if (selectMode === '하나만') {
      // Pick the single item with the highest points (tie-break by item.order, then ruleOrder)
      const sorted = [...entries].sort((a, b) => {
        const pa = a.item.points ?? -Infinity;
        const pb = b.item.points ?? -Infinity;
        if (pb !== pa) return pb - pa;
        if (a.item.order !== b.item.order) return a.item.order - b.item.order;
        return a.ruleOrder - b.ruleOrder;
      });
      const best = sorted[0];
      selections[best.item.id] = 1;
      autoSectionIds.add(sectionId);
      autoItems.push({
        itemId: best.item.id,
        itemName: best.item.name,
        sectionId: best.section.id,
        sectionName: best.section.name,
        points: best.item.points ?? 0,
        input: best.input,
        source: best.source,
        note: best.note,
      });
    } else if (selectMode === '여러개') {
      const seenItems = new Set<string>();
      for (const entry of entries) {
        if (seenItems.has(entry.item.id)) continue;
        seenItems.add(entry.item.id);
        selections[entry.item.id] = 1;
        autoSectionIds.add(sectionId);
        autoItems.push({
          itemId: entry.item.id,
          itemName: entry.item.name,
          sectionId: entry.section.id,
          sectionName: entry.section.name,
          points: entry.item.points ?? 0,
          input: entry.input,
          source: entry.source,
          note: entry.note,
        });
      }
    }
  }

  const seenCandidates = new Set<string>();
  for (const cand of rawCandidates) {
    // Skip candidates in sections that already have an auto-selected item
    if (autoSectionIds.has(cand.section.id)) continue;
    if (selections[cand.item.id]) continue;
    if (seenCandidates.has(cand.item.id)) continue;
    seenCandidates.add(cand.item.id);
    candidateItems.push({
      itemId: cand.item.id,
      itemName: cand.item.name,
      sectionId: cand.section.id,
      sectionName: cand.section.name,
      points: cand.item.points ?? 0,
      input: cand.input,
      source: cand.source,
      note: cand.note,
    });
  }

  return {
    selections,
    autoItems,
    candidateItems,
    missingInputs,
    inputs,
  };
}
