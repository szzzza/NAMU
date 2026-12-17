import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import {
  PointsCalculatorItem,
  PointsCalculatorV2,
} from '../../types';
import {
  calculatePoints,
  evaluateSwitchCondition,
} from '../pointsEngine';
import {
  POINTS_EXCEL_HEADERS,
  POINTS_EXCEL_SHEETS,
  arePointsCalculatorsEqual,
  buildPointsExcelWorkbook,
  convertLegacyCalculatorsToV2,
  parsePointsExcelWorkbook,
} from '../../services/pointsExcelService';

// ============================================================
// Helper factories for Section 9 verification examples (#2-#10)
// ============================================================

function createE74Fixture(): PointsCalculatorV2 {
  return {
    id: 'e74',
    visaCode: 'E-7-4',
    title: 'E-7-4 숙련기능인력 점수제',
    taskScope: '체류자격 변경',
    maxScore: 300,
    passSummary: '총점 200점 이상, 소득·한국어 각 50점 이상',
    notice: '한국어 요건 유예 시 2년 내 보완 필요',
    source: '체류민원 매뉴얼 p.100',
    order: 1,
    enabled: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
    sections: [
      {
        id: 'sec_income',
        parentId: '',
        name: '소득',
        kind: '기본',
        selectMode: '하나만',
        cap: 120,
        order: 1,
        items: [
          { id: 'inc_2600', name: '2,600만원 이상', points: 50, order: 1, status: '확정' },
          { id: 'inc_3000', name: '3,000만원 이상', points: 70, order: 2, status: '확정' },
          { id: 'inc_4000', name: '4,000만원 이상', points: 95, order: 3, status: '확정' },
          { id: 'inc_5000', name: '5,000만원 이상', points: 120, order: 4, status: '확정' },
        ],
      },
      {
        id: 'sec_korean',
        parentId: '',
        name: '한국어 능력',
        kind: '기본',
        selectMode: '하나만',
        cap: 120,
        order: 2,
        items: [
          { id: 'kor_2', name: 'TOPIK 2급 / KIIP 2단계', points: 50, order: 1, status: '확정' },
          { id: 'kor_3', name: 'TOPIK 3급 / KIIP 3단계', points: 80, order: 2, status: '확정' },
          { id: 'kor_4', name: 'TOPIK 4급 이상', points: 120, order: 3, status: '확정' },
          { id: 'kor_pending', name: '추후 확정 특례 한국어', points: null, order: 4, status: '미확인', statusReason: '지침 미확정' },
        ],
      },
      {
        id: 'sec_age',
        parentId: '',
        name: '연령',
        kind: '기본',
        selectMode: '하나만',
        cap: 60,
        order: 3,
        items: [
          { id: 'age_27', name: '27~33세', points: 60, order: 1, status: '확정' },
          { id: 'age_34', name: '34~40세', points: 50, order: 2, status: '확정' },
        ],
      },
      {
        id: 'sec_bonus',
        parentId: '',
        name: '가점',
        kind: '가점',
        selectMode: '여러개',
        cap: 110,
        order: 4,
        items: [
          { id: 'bon_rec', name: '고용기업 추천', points: 50, order: 1, status: '확정' },
          { id: 'bon_rural', name: '인구감소지역 근무', points: 20, order: 2, status: '추정', statusReason: '세부 지침 확인 필요' },
        ],
      },
      {
        id: 'sec_deduct',
        parentId: '',
        name: '감점',
        kind: '감점',
        selectMode: '여러개',
        cap: 50,
        order: 5,
        items: [
          { id: 'ded_fine', name: '벌금 100만원 미만 1회', points: -10, order: 1, status: '확정' },
          { id: 'ded_tax', name: '조세체납 1회', points: -20, order: 2, status: '확정' },
          { id: 'ded_law', name: '출입국관리법 위반 2회', points: -20, order: 3, status: '확정' },
          { id: 'ded_extra', name: '추가 위반 1회', points: -30, order: 4, status: '확정' },
        ],
      },
    ],
    rules: [
      { id: 'r_total', kind: '총점이상', targetSectionId: '', value: 200, when: '', orGroup: '', branch: '', description: '총점 200점 이상' },
      { id: 'r_inc', kind: '묶음이상', targetSectionId: 'sec_income', value: 50, when: '', orGroup: '', branch: '', description: '소득 50점 이상' },
      {
        id: 'r_kor',
        kind: '묶음이상',
        targetSectionId: 'sec_korean',
        value: 50,
        when: '스위치끔:sw_kor_defer',
        orGroup: '',
        branch: '',
        description: '한국어 50점 이상',
      },
    ],
    switches: [
      {
        id: 'sw_kor_defer',
        name: '한국어 요건 2년 유예(특례)',
        description: '한시적 한국어 50점 최소 요건 면제',
      },
    ],
    periods: [],
    prereqs: [
      { id: 'p1', kind: '기본요건', text: '최근 10년간 E-9/E-10/H-2 자격으로 4년 이상 합법 체류' },
    ],
  };
}

function createF27Fixture(): PointsCalculatorV2 {
  return {
    id: 'f27',
    visaCode: 'F-2-7',
    title: 'F-2-7 점수제 우수인재',
    taskScope: '체류자격 변경',
    maxScore: 170,
    passSummary: '총점 80점 이상',
    notice: '',
    source: '체류민원 매뉴얼',
    order: 2,
    enabled: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
    sections: [
      {
        id: 'sec_age',
        parentId: '',
        name: '연령',
        kind: '기본',
        selectMode: '하나만',
        cap: 25,
        order: 1,
        items: [{ id: 'f27_age_25', name: '25~29세', points: 25, order: 1, status: '확정' }],
      },
      {
        id: 'sec_edu',
        parentId: '',
        name: '학력',
        kind: '기본',
        selectMode: '하나만',
        cap: 25,
        order: 2,
        items: [{ id: 'f27_edu_20', name: '학사(이공계)', points: 20, order: 1, status: '확정' }],
      },
      {
        id: 'sec_kor',
        parentId: '',
        name: '한국어',
        kind: '기본',
        selectMode: '하나만',
        cap: 20,
        order: 3,
        items: [{ id: 'f27_kor_18', name: 'TOPIK 4급', points: 18, order: 1, status: '확정' }],
      },
      {
        id: 'sec_income',
        parentId: '',
        name: '연간 소득',
        kind: '기본',
        selectMode: '하나만',
        cap: 60,
        order: 4,
        items: [
          { id: 'f27_inc_30', name: '3천~4천만원', points: 30, order: 1, status: '확정' },
          { id: 'f27_inc_50', name: '5천~6천만원', points: 50, order: 2, status: '확정' },
        ],
      },
      {
        id: 'sec_bonus',
        parentId: '',
        name: '가점',
        kind: '가점',
        selectMode: '여러개',
        cap: 40,
        order: 5,
        items: [
          { id: 'f27_b1', name: '한국전 참전국 우수인재', points: 20, order: 1, status: '확정' },
          { id: 'f27_b2', name: '국내 학위 취득', points: 15, order: 2, status: '확정' },
          { id: 'f27_b3', name: '사회통합프로그램 이수', points: 10, order: 3, status: '확정' },
          { id: 'f27_b4', name: '사회봉사 활동', points: 7, order: 4, status: '확정' },
        ],
      },
    ],
    rules: [
      { id: 'f27_r_total', kind: '총점이상', targetSectionId: '', value: 80, when: '', orGroup: '', branch: '', description: '총점 80점 이상' },
    ],
    switches: [],
    periods: [
      {
        order: 1,
        stage: '최초',
        when: '',
        minTotal: 130,
        maxTotal: null,
        orSectionId: 'sec_income',
        orSectionMin: 50,
        period: '최대 5년',
      },
      {
        order: 2,
        stage: '최초',
        when: '',
        minTotal: 100,
        maxTotal: 129,
        orSectionId: '',
        orSectionMin: null,
        period: '최대 3년',
      },
      {
        order: 3,
        stage: '최초',
        when: '',
        minTotal: 80,
        maxTotal: 99,
        orSectionId: '',
        orSectionMin: null,
        period: '최대 1년',
      },
    ],
    prereqs: [],
  };
}

function createD101Fixture(): PointsCalculatorV2 {
  return {
    id: 'd101',
    visaCode: 'D-10-1',
    title: 'D-10-1 일반구직 점수제',
    taskScope: '사증발급/체류변경',
    maxScore: 190,
    passSummary: '총점 60점 이상, 기본항목 20점 이상',
    notice: '',
    source: '체류민원 매뉴얼',
    order: 3,
    enabled: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
    sections: [
      {
        id: 'sec_basic',
        parentId: '',
        name: '기본항목',
        kind: '기본',
        selectMode: '하나만',
        cap: 50,
        order: 1,
        items: [{ id: 'd101_b', name: '기본점수 35점', points: 35, order: 1, status: '확정' }],
      },
      {
        id: 'sec_career',
        parentId: '',
        name: '최근 10년 이내 근무경력',
        kind: '선택',
        selectMode: '여러개',
        cap: 15,
        order: 2,
        items: [],
      },
      {
        id: 'sec_career_kr',
        parentId: 'sec_career',
        name: '국내 근무경력',
        kind: '선택',
        selectMode: '하나만',
        cap: 15,
        order: 1,
        items: [{ id: 'd101_kr_10', name: '국내 2년 이상', points: 10, order: 1, status: '확정' }],
      },
      {
        id: 'sec_career_abroad',
        parentId: 'sec_career',
        name: '해외 근무경력',
        kind: '선택',
        selectMode: '하나만',
        cap: 15,
        order: 2,
        items: [{ id: 'd101_ab_10', name: '해외 2년 이상', points: 10, order: 1, status: '확정' }],
      },
    ],
    rules: [
      { id: 'd101_r1', kind: '총점이상', targetSectionId: '', value: 60, when: '', orGroup: '', branch: '', description: '총점 60점 이상' },
      { id: 'd101_r2', kind: '묶음이상', targetSectionId: 'sec_basic', value: 20, when: '', orGroup: '', branch: '', description: '기본항목 20점 이상' },
    ],
    switches: [],
    periods: [],
    prereqs: [],
  };
}

function createD84Fixture(): PointsCalculatorV2 {
  return {
    id: 'd84',
    visaCode: 'D-8-4',
    title: 'D-8-4 기술창업 점수제',
    taskScope: '체류자격 변경',
    maxScore: 448,
    passSummary: '총점 80점 이상(D-10-2 전환 시 50점 이상), 필수항목 1개 이상',
    notice: '',
    source: '체류민원 매뉴얼',
    order: 4,
    enabled: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
    sections: [
      {
        id: 'sec_req',
        parentId: '',
        name: '필수항목',
        kind: '필수',
        selectMode: '여러개',
        cap: 200,
        order: 1,
        items: [
          { id: 'd84_patent', name: '특허권 보유', points: 40, order: 1, status: '확정' },
        ],
      },
      {
        id: 'sec_opt',
        parentId: '',
        name: '선택항목',
        kind: '선택',
        selectMode: '여러개',
        cap: 248,
        order: 2,
        items: [
          { id: 'd84_oasis', name: 'OASIS 교육 수료', points: 15, order: 1, status: '확정' },
        ],
      },
    ],
    rules: [
      {
        id: 'd84_r_general',
        kind: '총점이상',
        targetSectionId: '',
        value: 80,
        when: '스위치끔:sw_d102',
        orGroup: '',
        branch: '',
        description: '일반 총점 80점 이상',
      },
      {
        id: 'd84_r_d102',
        kind: '총점이상',
        targetSectionId: '',
        value: 50,
        when: '스위치켬:sw_d102',
        orGroup: '',
        branch: '',
        description: 'D-10-2 전환 총점 50점 이상',
      },
      {
        id: 'd84_r_req_cnt',
        kind: '필수개수',
        targetSectionId: 'sec_req',
        value: 1,
        when: '',
        orGroup: '',
        branch: '',
        description: '필수항목 1개 이상 선택',
      },
    ],
    switches: [
      {
        id: 'sw_d102',
        name: 'D-10-2 기술창업준비 자격 보유',
      },
    ],
    periods: [],
    prereqs: [],
  };
}

function createF511Fixture(): PointsCalculatorV2 {
  return {
    id: 'f511',
    visaCode: 'F-5-11',
    title: 'F-5-11 특정분야 능력보유자(점수제)',
    taskScope: '영주자격 변경',
    maxScore: 200,
    passSummary: '일반 120점 / 특례 100점 이상',
    notice: '',
    source: '체류민원 매뉴얼',
    order: 5,
    enabled: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
    sections: [
      {
        id: 'sec_req',
        parentId: '',
        name: '필수항목',
        kind: '필수',
        selectMode: '여러개',
        cap: 150,
        order: 1,
        items: [{ id: 'f511_req_60', name: '국제학술지 논문', points: 60, order: 1, status: '확정' }],
      },
      {
        id: 'sec_opt',
        parentId: '',
        name: '선택항목',
        kind: '선택',
        selectMode: '여러개',
        cap: 100,
        order: 2,
        items: [{ id: 'f511_opt_50', name: '경력/수상', points: 50, order: 1, status: '확정' }],
      },
    ],
    rules: [
      {
        id: 'f511_r_normal',
        kind: '총점이상',
        targetSectionId: '',
        value: 120,
        when: '스위치끔:sw_special',
        orGroup: '',
        branch: '',
        description: '일반 총점 120점 이상',
      },
      {
        id: 'f511_r_special',
        kind: '총점이상',
        targetSectionId: '',
        value: 100,
        when: '스위치켬:sw_special',
        orGroup: '',
        branch: '',
        description: '특례 총점 100점 이상',
      },
      {
        id: 'f511_r_req',
        kind: '필수개수',
        targetSectionId: 'sec_req',
        value: 1,
        when: '',
        orGroup: '',
        branch: '',
        description: '필수항목 1개 이상',
      },
    ],
    switches: [
      { id: 'sw_special', name: '관계부처 추천 특례' },
    ],
    periods: [],
    prereqs: [],
  };
}

function createKStarFixture(): PointsCalculatorV2 {
  return {
    id: 'kstar',
    visaCode: 'K-STAR',
    title: 'K-STAR(F-2-7S) 우수이공계 인재',
    taskScope: '체류자격 변경',
    maxScore: 200,
    passSummary: '총점 180점 이상',
    notice: '',
    source: '체류민원 매뉴얼',
    order: 6,
    enabled: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
    sections: [
      {
        id: 'sec_basic',
        parentId: '',
        name: '기본항목',
        kind: '기본',
        selectMode: '여러개',
        cap: 140,
        order: 1,
        items: [
          { id: 'ks_b1', name: '이공계 박사학위', points: 70, order: 1, status: '확정' },
          { id: 'ks_b2', name: '연구실적 기본', points: 60, order: 2, status: '확정' },
        ],
      },
      {
        id: 'sec_pub',
        parentId: '',
        name: 'SCI 논문/특허 건수',
        kind: '가점',
        selectMode: '건수',
        cap: 60,
        order: 2,
        items: [
          { id: 'ks_paper', name: 'SCI급 주저자 논문 (편당)', points: 20, maxCount: 5, order: 1, status: '확정' },
        ],
      },
    ],
    rules: [
      { id: 'ks_r_total', kind: '총점이상', targetSectionId: '', value: 180, when: '', orGroup: '', branch: '', description: '총점 180점 이상' },
    ],
    switches: [],
    periods: [],
    prereqs: [],
  };
}

function createOrGroupFixture(): PointsCalculatorV2 {
  return {
    id: 'or_test',
    visaCode: 'TEST-OR',
    title: 'OR 분기 테스트 계산기',
    taskScope: '테스트',
    maxScore: 200,
    passSummary: '분기1 또는 분기2 충족',
    notice: '',
    source: '',
    order: 7,
    enabled: true,
    updatedAt: '2026-01-01T00:00:00.000Z',
    sections: [
      {
        id: 'sec_a',
        parentId: '',
        name: '항목A',
        kind: '기본',
        selectMode: '하나만',
        cap: 100,
        order: 1,
        items: [
          { id: 'a_30', name: 'A 30점', points: 30, order: 1, status: '확정' },
          { id: 'a_60', name: 'A 60점', points: 60, order: 2, status: '확정' },
        ],
      },
      {
        id: 'sec_b',
        parentId: '',
        name: '항목B',
        kind: '기본',
        selectMode: '하나만',
        cap: 100,
        order: 2,
        items: [
          { id: 'b_40', name: 'B 40점', points: 40, order: 1, status: '확정' },
          { id: 'b_80', name: 'B 80점', points: 80, order: 2, status: '확정' },
        ],
      },
    ],
    rules: [
      // Branch 1: total >= 100 AND sec_a >= 60
      { id: 'or1_a', kind: '총점이상', targetSectionId: '', value: 100, when: '', orGroup: 'G1', branch: 'B1', description: '총점 100 이상' },
      { id: 'or1_b', kind: '묶음이상', targetSectionId: 'sec_a', value: 60, when: '', orGroup: 'G1', branch: 'B1', description: '항목A 60 이상' },
      // Branch 2: sec_b >= 80
      { id: 'or2_a', kind: '묶음이상', targetSectionId: 'sec_b', value: 80, when: '', orGroup: 'G1', branch: 'B2', description: '항목B 80 이상' },
    ],
    switches: [],
    periods: [],
    prereqs: [],
  };
}

// ============================================================
// Run Tests
// ============================================================

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  PASS: ${name}`);
}

console.log('=== Points Calculator V2 Unit Tests ===');

test('evaluateSwitchCondition handles empty, on, and off conditions', () => {
  const active = new Set(['sw_a']);
  assert.equal(evaluateSwitchCondition(undefined, active), true);
  assert.equal(evaluateSwitchCondition('', active), true);
  assert.equal(evaluateSwitchCondition('스위치켬:sw_a', active), true);
  assert.equal(evaluateSwitchCondition('스위치켬:sw_b', active), false);
  assert.equal(evaluateSwitchCondition('스위치끔:sw_a', active), false);
  assert.equal(evaluateSwitchCondition('스위치끔:sw_b', active), true);
});

test('#2 E-7-4 basic pass (income 95 + korean 80 + age 60 = 235 >= 200)', () => {
  const calc = createE74Fixture();
  const res = calculatePoints(calc, { inc_4000: 1, kor_3: 1, age_27: 1 }, []);
  assert.equal(res.totalScore, 235);
  assert.equal(res.passed, true);
  assert.equal(res.ruleResults.length, 3);
  assert.equal(res.ruleResults.every((r) => r.passed), true);
});

test('#3 E-7-4 Korean rule fail -> switch waiver pass + estimated item warning + 미확인 ignored', () => {
  const calc = createE74Fixture();
  const selections = { inc_5000: 1, age_27: 1, bon_rec: 1, bon_rural: 1, kor_pending: 1 };

  const failRes = calculatePoints(calc, selections, []);
  assert.equal(failRes.totalScore, 250);
  assert.equal(failRes.passed, false);
  const korRule = failRes.ruleResults.find((r) => r.rule.id === 'r_kor');
  assert.ok(korRule);
  assert.equal(korRule.passed, false);
  assert.equal(korRule.shortfall, 50);
  assert.equal(failRes.selectedEstimatedItems.length, 1);
  assert.equal(failRes.selectedEstimatedItems[0].item.id, 'bon_rural');

  // Turn on Korean deferral switch -> r_kor is skipped -> passed!
  const passRes = calculatePoints(calc, selections, ['sw_kor_defer']);
  assert.equal(passRes.totalScore, 250);
  assert.equal(passRes.passed, true);
  assert.equal(passRes.ruleResults.find((r) => r.rule.id === 'r_kor'), undefined);
});

test('#4 E-7-4 deductions sum (-10 -20 -20 = -50, and clamped at -cap = -50 when exceeding)', () => {
  const calc = createE74Fixture();
  const res3 = calculatePoints(
    calc,
    { inc_5000: 1, kor_4: 1, age_27: 1, ded_fine: 1, ded_tax: 1, ded_law: 1 },
    []
  );
  assert.equal(res3.sectionScores['sec_deduct'], -50);
  assert.equal(res3.totalScore, 120 + 120 + 60 - 50);

  // Adding another -30 deduction still clamps at -50
  const res4 = calculatePoints(
    calc,
    { inc_5000: 1, kor_4: 1, age_27: 1, ded_fine: 1, ded_tax: 1, ded_law: 1, ded_extra: 1 },
    []
  );
  assert.equal(res4.sectionScores['sec_deduct'], -50);
  assert.equal(res4.totalScore, 250);
});

test('#5 F-2-7 total 113 + stay period 5년 via orSectionId (sec_income >= 50)', () => {
  const calc = createF27Fixture();
  const res = calculatePoints(
    calc,
    { f27_age_25: 1, f27_edu_20: 1, f27_kor_18: 1, f27_inc_50: 1 },
    []
  );
  assert.equal(res.totalScore, 113);
  assert.equal(res.passed, true);
  assert.equal(res.matchedPeriod?.period, '최대 5년');
});

test('#6 F-2-7 bonus cap 40 (20 + 15 + 10 + 7 = 52 -> clamped to 40)', () => {
  const calc = createF27Fixture();
  const res = calculatePoints(
    calc,
    { f27_age_25: 1, f27_inc_30: 1, f27_b1: 1, f27_b2: 1, f27_b3: 1, f27_b4: 1 },
    []
  );
  assert.equal(res.sectionRawScores['sec_bonus'], 52);
  assert.equal(res.sectionScores['sec_bonus'], 40);
  assert.equal(res.totalScore, 25 + 30 + 40);
  assert.equal(res.matchedPeriod?.period, '최대 1년');
});

test('#7 D-10-1 hierarchical work experience parent cap 15 (kr 10 + abroad 10 = 20 -> 15)', () => {
  const calc = createD101Fixture();
  const res = calculatePoints(
    calc,
    { d101_b: 1, d101_kr_10: 1, d101_ab_10: 1 },
    []
  );
  assert.equal(res.sectionScores['sec_career_kr'], 10);
  assert.equal(res.sectionScores['sec_career_abroad'], 10);
  assert.equal(res.sectionRawScores['sec_career'], 20);
  assert.equal(res.sectionScores['sec_career'], 15);
  assert.equal(res.totalScore, 50); // 35 + 15
  assert.equal(res.passed, false); // needs 60
});

test('#8 D-8-4 total 55 fail -> D-10-2 switch pass + 필수개수 check', () => {
  const calc = createD84Fixture();
  const failRes = calculatePoints(calc, { d84_patent: 1, d84_oasis: 1 }, []);
  assert.equal(failRes.totalScore, 55);
  assert.equal(failRes.passed, false);

  const passRes = calculatePoints(calc, { d84_patent: 1, d84_oasis: 1 }, ['sw_d102']);
  assert.equal(passRes.totalScore, 55);
  assert.equal(passRes.passed, true);

  // Without mandatory item, even with switch on, 필수개수 fails
  const noReqRes = calculatePoints(calc, { d84_oasis: 1 }, ['sw_d102']);
  assert.equal(noReqRes.passed, false);
  const reqRule = noReqRes.ruleResults.find((r) => r.rule.id === 'd84_r_req_cnt');
  assert.equal(reqRule?.passed, false);
  assert.equal(reqRule?.shortfall, 1);
});

test('#9 F-5-11 mandatory+elective 110 with switch off fail -> switch on pass', () => {
  const calc = createF511Fixture();
  const selections = { f511_req_60: 1, f511_opt_50: 1 };

  const failRes = calculatePoints(calc, selections, []);
  assert.equal(failRes.totalScore, 110);
  assert.equal(failRes.passed, false);

  const passRes = calculatePoints(calc, selections, ['sw_special']);
  assert.equal(passRes.totalScore, 110);
  assert.equal(passRes.passed, true);
});

test('#10 K-STAR count-mode (건수) cap 60 (4 papers * 20 = 80 -> 60) + basic 130 = 190 pass', () => {
  const calc = createKStarFixture();
  const res = calculatePoints(calc, { ks_b1: 1, ks_b2: 1, ks_paper: 4 }, []);
  assert.equal(res.sectionRawScores['sec_pub'], 80);
  assert.equal(res.sectionScores['sec_pub'], 60);
  assert.equal(res.totalScore, 190);
  assert.equal(res.passed, true);

  // Count clamped by maxCount (5) even if input is 10
  const resOverflow = calculatePoints(calc, { ks_paper: 10 }, []);
  assert.equal(resOverflow.sectionRawScores['sec_pub'], 100);
  assert.equal(resOverflow.sectionScores['sec_pub'], 60);
});

test('orGroup + branch OR rule evaluation', () => {
  const calc = createOrGroupFixture();
  // Branch 2 satisfied (b_80 = 80) even though Branch 1 fails (total=80<100, a=0<60)
  const passB2 = calculatePoints(calc, { b_80: 1 }, []);
  assert.equal(passB2.passed, true);
  assert.equal(passB2.orGroupResults[0].passed, true);

  // Branch 1 satisfied (a_60 + b_40 = 100, a=60)
  const passB1 = calculatePoints(calc, { a_60: 1, b_40: 1 }, []);
  assert.equal(passB1.passed, true);

  // Neither branch satisfied (a_30 + b_40 = 70)
  const failBoth = calculatePoints(calc, { a_30: 1, b_40: 1 }, []);
  assert.equal(failBoth.passed, false);
});

test('Excel export -> re-import round-trip produces unchanged diff and 0 errors, ignoring 안내 & 검산예시', () => {
  const fixtures = [
    createE74Fixture(),
    createF27Fixture(),
    createD101Fixture(),
    createD84Fixture(),
    createF511Fixture(),
    createKStarFixture(),
    createOrGroupFixture(),
  ];

  const wb = buildPointsExcelWorkbook(fixtures);
  // Add an extra 검산예시 sheet to verify it is ignored cleanly
  const verifySheet = XLSX.utils.aoa_to_sheet([['예시', '결과'], ['E-7-4', 235]]);
  XLSX.utils.book_append_sheet(wb, verifySheet, '검산예시');

  // Round-trip through binary buffer to simulate real file download/upload
  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  const reloadedWb = XLSX.read(buf, { type: 'array' });

  const importRes = parsePointsExcelWorkbook(reloadedWb, fixtures);
  assert.equal(importRes.errors.length, 0, `Unexpected errors: ${JSON.stringify(importRes.errors)}`);
  assert.equal(importRes.calculators.length, fixtures.length);

  for (const item of importRes.previews) {
    assert.equal(
      item.diffStatus,
      'unchanged',
      `Calculator ${item.calculator.id} should be unchanged after round-trip, got ${item.diffStatus}`
    );
  }

  // Warnings should report the 1 추정 item and 1 미확인 item from E-7-4
  assert.ok(importRes.warnings.some((w) => w.message.includes('추정')));
  assert.ok(importRes.warnings.some((w) => w.message.includes('미확인')));

  // Verify arePointsCalculatorsEqual returns false when modified
  const modifiedE74: PointsCalculatorV2 = {
    ...fixtures[0],
    maxScore: 310,
  };
  assert.equal(arePointsCalculatorsEqual(fixtures[0], modifiedE74), false);
});

test('Excel validation catches missing sheets, bad headers, cycles, missing refs, invalid enums/when, and positive deduction warning', () => {
  // 1. Missing required sheet
  const wbMissing = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    wbMissing,
    XLSX.utils.aoa_to_sheet([[...POINTS_EXCEL_HEADERS[POINTS_EXCEL_SHEETS.CALCULATORS]]]),
    POINTS_EXCEL_SHEETS.CALCULATORS
  );
  const resMissing = parsePointsExcelWorkbook(wbMissing, []);
  assert.ok(resMissing.errors.some((e) => e.message.includes('필수 시트')));

  // 2. Comprehensive invalid rows across all 7 sheets
  const wbBad = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    wbBad,
    XLSX.utils.aoa_to_sheet([
      [...POINTS_EXCEL_HEADERS[POINTS_EXCEL_SHEETS.CALCULATORS]],
      // 계산기ID, 체류자격, 계산기이름, 적용업무, 만점, 통과기준요약, 안내문, 근거, 순서, 사용여부
      ['c1', 'E-7-4', '테스트', '변경', 300, '200점', '', '', 1, 'Y'],
      ['c1', 'E-7-4', '중복ID', '변경', 300, '200점', '', '', 2, 'Y'],
    ]),
    POINTS_EXCEL_SHEETS.CALCULATORS
  );
  XLSX.utils.book_append_sheet(
    wbBad,
    XLSX.utils.aoa_to_sheet([
      [...POINTS_EXCEL_HEADERS[POINTS_EXCEL_SHEETS.SECTIONS]],
      // 계산기ID, 묶음ID, 상위묶음ID, 묶음이름, 종류, 상한점수, 선택방식, 설명, 근거, 순서
      ['c1', 's1', 's2', '순환1', '기본', 100, '하나만', '', '', 1],
      ['c1', 's2', 's1', '순환2', '잘못된종류', 100, '잘못된방식', '', '', 2],
      ['c1', 's_ded', '', '감점묶음', '감점', 50, '여러개', '', '', 3],
      ['c_none', 's_orphan', '', '고아묶음', '기본', 10, '하나만', '', '', 4],
    ]),
    POINTS_EXCEL_SHEETS.SECTIONS
  );
  XLSX.utils.book_append_sheet(
    wbBad,
    XLSX.utils.aoa_to_sheet([
      [...POINTS_EXCEL_HEADERS[POINTS_EXCEL_SHEETS.ITEMS]],
      // 계산기ID, 묶음ID, 항목ID, 항목이름, 점수, 최대건수, 기준비고, 근거, 확인상태, 확인사유, 순서
      ['c1', 's_ded', 'it_pos', '양수감점', 10, '', '', '', '확정', '', 1],
      ['c1', 's1', 'it_nopoints', '점수누락확인항목', '', '', '', '', '확정', '', 2],
      ['c1', 's_missing', 'it_badsec', '없는구역', 5, '', '', '', '확정', '', 3],
    ]),
    POINTS_EXCEL_SHEETS.ITEMS
  );
  XLSX.utils.book_append_sheet(
    wbBad,
    XLSX.utils.aoa_to_sheet([
      [...POINTS_EXCEL_HEADERS[POINTS_EXCEL_SHEETS.RULES]],
      // 계산기ID, 조건ID, 조건종류, 대상묶음ID, 기준값, 적용조건, 택일그룹, 분기, 설명, 근거
      ['c1', 'r1', '묶음이상', 'sec_unknown', 10, '잘못된형식:sw1', '', '', '잘못된조건', ''],
      ['c1', 'r2', '총점이상', '', 100, '스위치켬:sw_unknown', '', '', '없는스위치', ''],
    ]),
    POINTS_EXCEL_SHEETS.RULES
  );
  XLSX.utils.book_append_sheet(
    wbBad,
    XLSX.utils.aoa_to_sheet([[...POINTS_EXCEL_HEADERS[POINTS_EXCEL_SHEETS.SWITCHES]]]),
    POINTS_EXCEL_SHEETS.SWITCHES
  );
  XLSX.utils.book_append_sheet(
    wbBad,
    XLSX.utils.aoa_to_sheet([
      [...POINTS_EXCEL_HEADERS[POINTS_EXCEL_SHEETS.PERIODS]],
      // 계산기ID, 순서, 단계, 적용조건, 총점이상, 총점이하, 또는묶음ID, 또는묶음점수이상, 허가기간, 비고, 근거
      ['c1', 1, '최초', '', 80, 100, 'sec_bad_or', 50, '1년', '', ''],
    ]),
    POINTS_EXCEL_SHEETS.PERIODS
  );
  XLSX.utils.book_append_sheet(
    wbBad,
    XLSX.utils.aoa_to_sheet([[...POINTS_EXCEL_HEADERS[POINTS_EXCEL_SHEETS.PREREQS]]]),
    POINTS_EXCEL_SHEETS.PREREQS
  );

  const resBad = parsePointsExcelWorkbook(wbBad, []);
  const errMsgs = resBad.errors.map((e) => e.message).join('\n');
  const warnMsgs = resBad.warnings.map((w) => w.message).join('\n');
  assert.ok(errMsgs.includes('중복'), `Should flag duplicate calc ID. Got:\n${errMsgs}`);
  assert.ok(errMsgs.includes('순환'), `Should flag parentId cycle. Got:\n${errMsgs}`);
  assert.ok(errMsgs.includes('종류') || errMsgs.includes('선택방식'), `Should flag invalid enum. Got:\n${errMsgs}`);
  assert.ok(errMsgs.includes('점수'), `Should flag missing points on 확정 item. Got:\n${errMsgs}`);
  assert.ok(errMsgs.includes('스위치') || errMsgs.includes('적용조건'), `Should flag bad when / unknown switch. Got:\n${errMsgs}`);
  assert.ok(errMsgs.includes('sec_bad_or'), `Should flag missing orSectionId. Got:\n${errMsgs}`);
  assert.ok(warnMsgs.includes('감점'), `Should warn positive points on 감점. Got:\n${warnMsgs}`);
});

test('convertLegacyCalculatorsToV2 converts legacy V1 format accurately', () => {
  const legacy: PointsCalculatorItem[] = [
    {
      id: 'legacy_e74',
      visaCode: 'E-7-4',
      title: '기존 E-7-4',
      description: '기존 설명',
      passThreshold: 200,
      maxScore: 300,
      bonusLimit: 70,
      notice: '유의사항',
      updatedAt: '2026-01-01T00:00:00.000Z',
      categories: [
        {
          id: 'cat_inc',
          name: '소득',
          type: 'basic',
          selectionType: 'single',
          maxPoints: 120,
          items: [
            { id: 'i1', name: '3천만원', points: 70 },
          ],
        },
        {
          id: 'cat_ded',
          name: '감점',
          type: 'deduction',
          selectionType: 'multiple',
          items: [
            { id: 'd1', name: '위반', points: 10 }, // positive in legacy -> converted to -10
          ],
        },
      ],
    },
  ];

  const converted = convertLegacyCalculatorsToV2(legacy);
  assert.equal(converted.length, 1);
  const c = converted[0];
  assert.equal(c.id, 'legacy_e74');
  assert.equal(c.sections.length, 2);
  assert.equal(c.sections[0].kind, '기본');
  assert.equal(c.sections[0].selectMode, '하나만');
  assert.equal(c.sections[1].kind, '감점');
  assert.equal(c.sections[1].items[0].points, -10);
  assert.equal(c.rules.length, 1);
  assert.equal(c.rules[0].kind, '총점이상');
  assert.equal(c.rules[0].value, 200);
});

console.log(`\nAll ${passed} tests passed!`);
