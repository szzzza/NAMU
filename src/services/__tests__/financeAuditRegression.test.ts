import assert from 'node:assert/strict';
import {
  classifyStandardTransaction,
  evaluateLegacyDashboardSummary,
  evaluateLegacyFinanceSummary,
  evaluateStandardEmployeeSettlement,
  evaluateStandardFinanceSummary,
  getKstDateString,
  getKstMonthString,
  isValidCalendarDate,
  parseStrictPositiveAmount,
  runFinanceDataAudit,
} from '../financeAuditService';

interface TestCase {
  name: string;
  fn: () => void;
}

const tests: TestCase[] = [];

function test(name: string, fn: () => void) {
  tests.push({ name, fn });
}

// 1. 미입금 수임료(입금일 없음)는 확정 매출에서 제외되고 검증에서 VIRTUAL_WITHOUT_DEPOSIT_DATE로 탐지됨
test('1. 입금일 없는 미입금 수임료는 표준 매출 제외 및 가상거래 오류 탐지', () => {
  const report = runFinanceDataAudit({
    transactions: [],
    receivables: [],
    tasks: [
      {
        id: 'task-unpaid-1',
        customerName: '홍길동',
        contractDate: '2026-04-10',
        itemizedFees: [{ id: 'fee-1', label: '수임료', amount: 500000, date: '', isPaid: false }],
      },
    ],
    jobSeekers: [],
    users: [],
    startDate: '2026-04-01',
    endDate: '2026-04-30',
    todayKst: '2026-04-20',
  });

  assert.equal(report.standardSummary.totalIncome, 0);
  assert.equal(report.legacyFinanceSummary.totalIncome, 500000);
  assert.ok(report.findings.some((f) => f.issueType === 'VIRTUAL_WITHOUT_DEPOSIT_DATE'));
});

// 2. 계약금 및 잔금 1회 정상 반영 vs 원장 미반영(MISSING_LEDGER_SYNC) 탐지
test('2. 계약금·잔금 원장 정상 반영 및 미반영 탐지', () => {
  const report = runFinanceDataAudit({
    transactions: [
      {
        id: 'tx-dp-1',
        type: 'income',
        date: '2026-04-05',
        amount: 300000,
        category: '계약금',
        status: 'completed',
        sourceType: 'task',
        sourceId: 'task-1',
        sourceFeeId: 'down_payment',
        customerName: '김민수',
      },
    ],
    receivables: [],
    tasks: [
      {
        id: 'task-1',
        customerName: '김민수',
        downPayment: 300000,
        downPaymentDate: '2026-04-05',
        balance: 700000,
        balanceDate: '2026-04-15',
      },
    ],
    jobSeekers: [],
    users: [],
    startDate: '2026-04-01',
    endDate: '2026-04-30',
    todayKst: '2026-04-20',
  });

  assert.equal(report.standardSummary.totalIncome, 300000);
  const missingBalance = report.findings.find(
    (f) => f.issueType === 'MISSING_LEDGER_SYNC' && f.sourceFeeId === 'balance'
  );
  assert.ok(missingBalance);
  assert.equal(missingBalance?.actionBucket, 'ADD');
  assert.equal(missingBalance?.diffAmount, 700000);
});

// 3. 동일 고객 + 동일 날짜 + 동일 금액의 서로 다른 2건 정상 거래가 병합/누락되지 않음
test('3. 동일 고객·날짜·금액의 별도 거래 2건 모두 표준 집계에 유지', () => {
  const summary = evaluateStandardFinanceSummary(
    [
      {
        id: 'tx-a',
        type: 'income',
        date: '2026-04-12',
        amount: 200000,
        category: '수임료',
        customerName: '이영희',
        status: 'completed',
        sourceType: 'task',
        sourceId: 'task-A',
        sourceFeeId: 'fee-A',
      },
      {
        id: 'tx-b',
        type: 'income',
        date: '2026-04-12',
        amount: 200000,
        category: '수임료',
        customerName: '이영희',
        status: 'completed',
        sourceType: 'task',
        sourceId: 'task-B',
        sourceFeeId: 'fee-B',
      },
    ],
    { startDate: '2026-04-01', endDate: '2026-04-30', todayKst: '2026-04-20' }
  );

  assert.equal(summary.totalIncome, 400000);
  assert.equal(summary.counts.income, 2);
});

// 4. 업무 + 외국인 구직자 연결 건 동일 수임료 이중 반영 의심 탐지
test('4. 연결된 업무-구직자 양쪽에 동일 수임료 존재 시 중복 의심 탐지', () => {
  const report = runFinanceDataAudit({
    transactions: [],
    receivables: [],
    tasks: [
      {
        id: 'task-js-1',
        jobSeekerId: 'seeker-1',
        customerName: '응우옌',
        downPayment: 400000,
        downPaymentDate: '2026-04-10',
      },
    ],
    jobSeekers: [
      {
        id: 'seeker-1',
        taskId: 'task-js-1',
        name: '응우옌',
        downPayment: 400000,
        downPaymentDate: '2026-04-10',
      },
    ],
    users: [],
    startDate: '2026-04-01',
    endDate: '2026-04-30',
    todayKst: '2026-04-20',
  });

  assert.ok(report.findings.some((f) => f.issueType === 'DUPLICATE_SUSPECT'));
});

// 5. 미수금 상태 불일치(원본 수납 완료 vs financial_receivables UNPAID) 및 중복 수납 탐지
test('5. 미수금 상태 불일치 및 중복 수납 탐지', () => {
  const report = runFinanceDataAudit({
    transactions: [
      {
        id: 'tx-rec-1',
        type: 'income',
        date: '2026-04-11',
        amount: 350000,
        category: '미수금 수납 (수임료)',
        status: 'completed',
        sourceType: 'task',
        sourceId: 'task-rec-1',
        sourceFeeId: 'rec-fee-1',
        customerName: '박지성',
      },
      {
        id: 'tx-rec-2',
        type: 'income',
        date: '2026-04-11',
        amount: 350000,
        category: '미수금 수납 (수임료)',
        status: 'completed',
        sourceType: 'task',
        sourceId: 'task-rec-1',
        sourceFeeId: 'rec-fee-1',
        customerName: '박지성',
      },
    ],
    receivables: [
      {
        id: 'rec-doc-1',
        sourceType: 'task',
        sourceId: 'task-rec-1',
        sourceFeeId: 'rec-fee-1',
        customerName: '박지성',
        amount: 350000,
        status: 'UNPAID',
        isActive: true,
      },
    ],
    tasks: [
      {
        id: 'task-rec-1',
        customerName: '박지성',
        itemizedFees: [
          { id: 'rec-fee-1', label: '미수금', type: 'receivable', amount: 350000, date: '2026-04-11', isPaid: true },
        ],
      },
    ],
    jobSeekers: [],
    users: [],
    startDate: '2026-04-01',
    endDate: '2026-04-30',
    todayKst: '2026-04-20',
  });

  assert.ok(report.findings.some((f) => f.issueType === 'RECEIVABLE_DUPLICATE_COLLECTION'));
  assert.ok(
    report.findings.some(
      (f) => f.issueType === 'RECEIVABLE_STATUS_MISMATCH' && f.collection === 'financial_receivables'
    )
  );
});

// 6. 삭제·취소 거래가 대시보드 가상거래로 부활하는 버그 감지 및 표준 집계 제외
test('6. 삭제·취소 거래 부활 위험 탐지 및 대시보드-재무관리 불일치 감지', () => {
  const report = runFinanceDataAudit({
    transactions: [
      {
        id: 'tx-cancelled-1',
        type: 'income',
        date: '2026-04-08',
        amount: 600000,
        category: '수임료',
        status: 'cancelled',
        isActive: false,
        sourceType: 'task',
        sourceId: 'task-del-1',
        sourceFeeId: 'fee-del-1',
        customerName: '최유리',
      },
    ],
    receivables: [],
    tasks: [
      {
        id: 'task-del-1',
        customerName: '최유리',
        itemizedFees: [{ id: 'fee-del-1', label: '수임료', amount: 600000, date: '2026-04-08', isPaid: true }],
      },
    ],
    jobSeekers: [],
    users: [],
    startDate: '2026-04-01',
    endDate: '2026-04-30',
    todayKst: '2026-04-20',
  });

  // Standard excludes cancelled tx cleanly
  assert.equal(report.standardSummary.totalIncome, 0);
  // Legacy Dashboard resurrects it while Legacy FinanceManagement keeps sourceFeeId (cancelled wasn't filtered in onSnapshot!)
  assert.equal(report.legacyDashboardSummary.totalIncome, 600000);
  assert.equal(report.legacyFinanceSummary.totalIncome, 0);
  assert.ok(report.findings.some((f) => f.issueType === 'DELETED_OR_CANCELLED_RESURRECTION'));
  assert.ok(report.findings.some((f) => f.issueType === 'DASHBOARD_FINANCE_DIVERGENCE'));
});

// 7. 예정(pending) 거래 및 미래 날짜 거래는 표준 확정 집계에서 제외됨
test('7. 예정(pending) 및 미래 날짜 거래는 표준 확정 매출/지출에서 제외', () => {
  const summary = evaluateStandardFinanceSummary(
    [
      { id: 'tx-ok', type: 'income', date: '2026-04-10', amount: 1000000, status: 'completed' },
      { id: 'tx-pending', type: 'income', date: '2026-04-12', amount: 500000, status: 'pending' },
      { id: 'tx-future', type: 'expense', date: '2026-04-28', amount: 200000, status: 'completed' },
    ],
    { startDate: '2026-04-01', endDate: '2026-04-30', todayKst: '2026-04-20' }
  );

  assert.equal(summary.totalIncome, 1000000);
  assert.equal(summary.totalExpense, 0);
  assert.equal(summary.counts.excludedPending, 1);
  assert.equal(summary.counts.excludedFuture, 1);
});

// 8. 환불 거래 분리 계산 (순매출 = 총수입 - 환불액, 총지출과 이중 차감 금지, 순매출 <= 0 시 수익률 null)
test('8. 환불 분리 공식(순매출=총수입-환불액) 및 순매출 0 이하 수익률 null 처리', () => {
  const normal = evaluateStandardFinanceSummary(
    [
      { id: 'inc-1', type: 'income', date: '2026-04-05', amount: 1000000, status: 'completed' },
      { id: 'ref-1', type: 'refund', date: '2026-04-06', amount: 200000, status: 'completed' },
      { id: 'exp-1', type: 'expense', date: '2026-04-07', amount: 300000, status: 'completed' },
    ],
    { startDate: '2026-04-01', endDate: '2026-04-30', todayKst: '2026-04-20' }
  );

  assert.equal(normal.totalIncome, 1000000);
  assert.equal(normal.totalRefund, 200000);
  assert.equal(normal.netSales, 800000);
  assert.equal(normal.totalExpense, 300000);
  assert.equal(normal.netProfit, 500000);
  assert.equal(normal.profitMargin, 62.5); // 500,000 / 800,000 * 100

  const zeroNetSales = evaluateStandardFinanceSummary(
    [
      { id: 'inc-2', type: 'income', date: '2026-04-05', amount: 200000, status: 'completed' },
      { id: 'ref-2', type: 'refund', date: '2026-04-06', amount: 200000, status: 'completed' },
    ],
    { startDate: '2026-04-01', endDate: '2026-04-30', todayKst: '2026-04-20' }
  );

  assert.equal(zeroNetSales.netSales, 0);
  assert.equal(zeroNetSales.profitMargin, null);
});

// 9. 메모에 '환불', '정산', '지출' 문자열이 포함된 정상 수입 거래가 오분류되지 않음
test('9. 메모 키워드 포함 정상 수입 거래는 type=income 유지 및 오분류 경고 탐지', () => {
  const cls = classifyStandardTransaction({
    type: 'income',
    category: '수임료',
    memo: '환불 불가 조건 동의 후 정산 완료 입금',
  });

  assert.equal(cls.kind, 'income');
  assert.equal(cls.legacyHeuristicWouldFlip, true);

  const report = runFinanceDataAudit({
    transactions: [
      {
        id: 'tx-memo-inc',
        type: 'income',
        date: '2026-04-09',
        amount: 450000,
        category: '수임료',
        memo: '환불 불가 조건 안내 후 입금',
        status: 'completed',
      },
    ],
    receivables: [],
    tasks: [],
    jobSeekers: [],
    users: [],
    startDate: '2026-04-01',
    endDate: '2026-04-30',
    todayKst: '2026-04-20',
  });

  assert.equal(report.standardSummary.totalIncome, 450000);
  assert.equal(report.standardSummary.totalExpense, 0);
  assert.equal(report.legacyFinanceSummary.totalIncome, 0); // Legacy bug: flipped to expense!
  assert.equal(report.legacyFinanceSummary.totalExpense, 450000);
  assert.ok(report.findings.some((f) => f.issueType === 'TYPE_OR_MEMO_MISMATCH'));
});

// 10. 개인지출 사원 귀속: 명시적 employeeId 우선, 동명이인/부분일치 이중 지급 차단, 환불 제외
test('10. 개인지출 정산: 동명이인 이중 지급 차단 및 환불 거래 제외', () => {
  const users = [
    { uid: 'u1', displayName: '김철', role: 'employee' as const, distributionRate: 50, accountNumber: '111-222-333333' },
    { uid: 'u2', displayName: '김철수', role: 'employee' as const, distributionRate: 50, accountNumber: '444-555-666666' },
  ];
  const txs = [
    // Explicit employeeId -> uniquely attributed to u2
    { id: 'exp-explicit', type: 'expense', date: '2026-04-10', amount: 100000, status: 'completed', employeeId: 'u2', bankAccount: '김철수' },
    // Legacy bankAccount '김철수' matches BOTH '김철' and '김철수' -> ambiguous, NEVER double-reimbursed!
    { id: 'exp-ambiguous', type: 'expense', date: '2026-04-11', amount: 80000, status: 'completed', bankAccount: '김철수 개인카드' },
    // Refund with employee bankAccount -> MUST NOT be reimbursed as personal expense!
    { id: 'ref-no-reimburse', type: 'refund', date: '2026-04-12', amount: 150000, status: 'completed', employeeId: 'u1', bankAccount: '김철' },
    // Company account -> not personal reimbursement
    { id: 'exp-corp', type: 'expense', date: '2026-04-13', amount: 50000, status: 'completed', bankAccount: '법인카드(나무)' },
  ];

  const settlement = evaluateStandardEmployeeSettlement(txs, users, 1000000, {
    startDate: '2026-04-01',
    endDate: '2026-04-30',
    todayKst: '2026-04-20',
  });

  const rowU1 = settlement.rows.find((r) => r.uid === 'u1')!;
  const rowU2 = settlement.rows.find((r) => r.uid === 'u2')!;

  assert.equal(rowU1.personalExpense, 0);
  assert.equal(rowU2.personalExpense, 100000);
  assert.deepEqual(settlement.ambiguousExpenseIds, ['exp-ambiguous']);
  assert.equal(settlement.rateSumValid, true);
});

// 11. 배분율 합계 오류, 음수/범위초과, 비활성 사원 배분율 검증
test('11. 배분율 합계 불일치 및 비활성 사원 배분율 경고 탐지', () => {
  const report = runFinanceDataAudit({
    transactions: [],
    receivables: [],
    tasks: [],
    jobSeekers: [],
    users: [
      { uid: 'u1', displayName: '사원A', distributionRate: 60, disabled: false },
      { uid: 'u2', displayName: '사원B', distributionRate: 50, disabled: false },
      { uid: 'u3', displayName: '퇴사자', distributionRate: 20, disabled: true },
    ],
    startDate: '2026-04-01',
    endDate: '2026-04-30',
    todayKst: '2026-04-20',
  });

  const rateFindings = report.findings.filter((f) => f.issueType === 'DISTRIBUTION_RATE_ERROR');
  assert.ok(rateFindings.length >= 2);
});

// 12. KST 월 경계(1일 00:30 KST = 전월 말일 15:30 UTC), 윤년(2/29), 비실존 날짜(2/30) 검증
test('12. KST 날짜/월 경계 및 윤년·비실존 날짜 엄격 검증', () => {
  // 2026-04-30T15:30:00Z === 2026-05-01 00:30 KST!
  const boundaryUtc = new Date('2026-04-30T15:30:00Z');
  assert.equal(getKstDateString(boundaryUtc), '2026-05-01');
  assert.equal(getKstMonthString(boundaryUtc), '2026-05');

  // 2025-12-31T15:00:00Z === 2026-01-01 00:00 KST!
  const yearBoundaryUtc = new Date('2025-12-31T15:00:00Z');
  assert.equal(getKstDateString(yearBoundaryUtc), '2026-01-01');

  assert.equal(isValidCalendarDate('2024-02-29'), true); // leap year
  assert.equal(isValidCalendarDate('2026-02-29'), false); // non-leap year
  assert.equal(isValidCalendarDate('2026-02-30'), false);
  assert.equal(isValidCalendarDate('2026-04-31'), false);
  assert.equal(isValidCalendarDate('2026-13-01'), false);
  assert.equal(isValidCalendarDate('2026-04-01'), true);
});

// 13. 비정상 금액(NaN, Infinity, 음수, 0원) 및 비실존 날짜 격리
test('13. NaN·Infinity·음수 금액 및 비실존 날짜 격리 (0원 자동 변환 금지)', () => {
  assert.equal(parseStrictPositiveAmount(NaN).valid, false);
  assert.equal(parseStrictPositiveAmount(Infinity).valid, false);
  assert.equal(parseStrictPositiveAmount(-50000).valid, false);
  assert.equal(parseStrictPositiveAmount(0).valid, false);
  assert.equal(parseStrictPositiveAmount(120000).valid, true);

  const report = runFinanceDataAudit({
    transactions: [
      { id: 'bad-date', type: 'income', date: '2026-02-30', amount: 100000, status: 'completed' },
      { id: 'bad-neg', type: 'income', date: '2026-04-10', amount: -50000, status: 'completed' },
      { id: 'bad-nan', type: 'expense', date: '2026-04-10', amount: Number.NaN, status: 'completed' },
      { id: 'good-1', type: 'income', date: '2026-04-10', amount: 250000, status: 'completed' },
    ],
    receivables: [],
    tasks: [],
    jobSeekers: [],
    users: [],
    startDate: '2026-04-01',
    endDate: '2026-04-30',
    todayKst: '2026-04-20',
  });

  assert.equal(report.standardSummary.totalIncome, 250000);
  assert.equal(report.standardSummary.counts.excludedInvalid, 3);
  const invalidFindings = report.findings.filter((f) => f.issueType === 'INVALID_DATE_OR_AMOUNT');
  assert.equal(invalidFindings.length, 3);
});

// 14. 삭제된 업무의 잔존 원장 거래(좀비 거래) CANCEL 검토 분류 탐지
test('14. 삭제된 업무의 잔존 원장 거래 CANCEL 검토 분류 탐지', () => {
  const report = runFinanceDataAudit({
    transactions: [
      {
        id: 'tx-zombie-1',
        type: 'income',
        date: '2026-04-05',
        amount: 300000,
        status: 'completed',
        taskId: 'task-deleted-1',
        sourceType: 'task',
        sourceId: 'task-deleted-1',
        sourceFeeId: 'down_payment',
        customerName: '삭제고객',
      },
    ],
    receivables: [],
    tasks: [{ id: 'task-deleted-1', isDeleted: true, customerName: '삭제고객' }],
    jobSeekers: [],
    users: [],
    startDate: '2026-04-01',
    endDate: '2026-04-30',
    todayKst: '2026-04-20',
  });

  const zombieFinding = report.findings.find(
    (f) => f.issueType === 'SOURCE_LINK_ERROR' && f.documentId === 'tx-zombie-1'
  );
  assert.ok(zombieFinding);
  assert.equal(zombieFinding?.actionBucket, 'CANCEL');
});

// 15. 원본 수임료 금액/날짜 불일치 및 수임료 구성항목 중복 의심 탐지
test('15. 원본-원장 금액/날짜 불일치 및 수임료 구성항목 합계 초과 탐지', () => {
  const report = runFinanceDataAudit({
    transactions: [
      {
        id: 'tx-mismatch-1',
        type: 'income',
        date: '2026-04-01',
        amount: 200000,
        status: 'completed',
        sourceType: 'task',
        sourceId: 'task-mm-1',
        sourceFeeId: 'down_payment',
        customerName: '정수진',
      },
    ],
    receivables: [],
    tasks: [
      {
        id: 'task-mm-1',
        customerName: '정수진',
        totalFee: 500000,
        downPayment: 300000,
        downPaymentDate: '2026-04-03',
        itemizedFees: [{ id: 'it-1', label: '추가수임료', amount: 300000, date: '2026-04-04', isPaid: true }],
      },
    ],
    jobSeekers: [],
    users: [],
    startDate: '2026-04-01',
    endDate: '2026-04-30',
    todayKst: '2026-04-20',
  });

  assert.ok(report.findings.some((f) => f.issueType === 'AMOUNT_MISMATCH' && f.diffAmount === 100000));
  assert.ok(report.findings.some((f) => f.issueType === 'DATE_MISMATCH'));
  assert.ok(report.findings.some((f) => f.issueType === 'FEE_COMPONENT_OVERLAP'));
});

// 16. 구버전 문서(선택 필드 누락) 안전 처리 및 읽기 전용 무결성 확인
test('16. 신규 선택 필드가 없는 구버전 문서 안전 처리 및 읽기 전용 보장', () => {
  const legacyTx = {
    id: 'legacy-1',
    type: 'income' as const,
    date: '2026-04-02',
    amount: 150000,
    category: '기타 수입',
    status: 'completed' as const,
  };
  const beforeSnapshot = JSON.stringify(legacyTx);

  const report = runFinanceDataAudit({
    transactions: [legacyTx],
    receivables: [],
    tasks: [],
    jobSeekers: [],
    users: [],
    startDate: '2026-04-01',
    endDate: '2026-04-30',
    todayKst: '2026-04-20',
  });

  assert.equal(report.readOnly, true);
  assert.equal(report.standardSummary.totalIncome, 150000);
  assert.equal(JSON.stringify(legacyTx), beforeSnapshot);
});

// 17. 순이익이 음수(적자)일 때 경고 플래그 반환
test('17. 적자(음수 순이익) 기간 정산 경고 플래그 검증', () => {
  const settlement = evaluateStandardEmployeeSettlement(
    [],
    [{ uid: 'u1', displayName: '사원1', distributionRate: 100 }],
    -200000,
    { startDate: '2026-04-01', endDate: '2026-04-30', todayKst: '2026-04-20' }
  );

  assert.equal(settlement.negativeNetProfitWarning, true);
});

// 18. 대문자 sourceType('TASK' / 'JOB_SEEKER') 원장 문서와 원본 수임료 정상 매칭 확인
test('18. 대문자 sourceType(TASK/JOB_SEEKER) 원장 문서와 원본 수임료 대소문자 무관 정상 매칭', () => {
  const report = runFinanceDataAudit({
    transactions: [
      {
        id: 'tx-upper-1',
        type: 'income',
        date: '2026-04-05',
        amount: 300000,
        category: '계약금',
        status: 'completed',
        sourceType: 'TASK',
        sourceId: 'task-upper-1',
        sourceFeeId: 'down_payment',
        customerName: '김대문',
      },
    ],
    receivables: [],
    tasks: [
      {
        id: 'task-upper-1',
        customerName: '김대문',
        downPayment: 300000,
        downPaymentDate: '2026-04-05',
      },
    ],
    jobSeekers: [],
    users: [],
    startDate: '2026-04-01',
    endDate: '2026-04-30',
    todayKst: '2026-04-20',
  });

  assert.equal(report.standardSummary.totalIncome, 300000);
  assert.equal(report.findings.filter((f) => f.issueType === 'MISSING_LEDGER_SYNC').length, 0);
});

// Execute all tests
let passed = 0;
let failed = 0;

for (const tc of tests) {
  try {
    tc.fn();
    passed++;
    console.log(`PASS | ${tc.name}`);
  } catch (err: any) {
    failed++;
    console.error(`FAIL | ${tc.name}`);
    console.error(`     -> ${err?.message || err}`);
  }
}

console.log(`\nSummary: ${passed}/${tests.length} passed, ${failed} failed`);
if (failed > 0) {
  process.exit(1);
}
