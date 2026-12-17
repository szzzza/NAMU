/**
 * NAMU 개인지출 환급 대상자(비용 부담자) 식별 방식 개선 회귀 테스트 (17개 시나리오 전체 검증)
 * 실행: npx tsx src/services/__tests__/expensePayerRegression.test.ts
 */
import assert from 'node:assert/strict';
import {
  ExpensePayerTransactionLike,
  ExpensePayerUser,
  buildExpensePayerOptions,
  buildLegacyVsStandardPayerAuditReport,
  calculateEmployeeSettlementAmounts,
  classifyLegacyExpensePayerMatch,
  decodeExpensePayerValue,
  encodeExpensePayerValue,
  formatExpensePayerLabel,
  isExpenseAttributedToEmployee,
  mergeExpensePayerForSync,
  resolveExpensePayerAttribution,
  summarizeUnidentifiedExpenses,
} from '../expensePayerService';
import { buildEmployeeSettlementSummary, isExpenseMatchedToUser } from '../financeExportService';
import { runFinanceDataAudit } from '../financeAuditService';

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void) {
  try {
    fn();
    console.log(`  [PASS] ${name}`);
    passed++;
  } catch (err: any) {
    console.error(`  [FAIL] ${name}`);
    console.error(`         ${err?.message || err}`);
    failed++;
  }
}

const baseUsers: ExpensePayerUser[] = [
  { uid: 'u-kim-1', displayName: '김민수', email: 'minsu.a@namu.kr', role: 'manager', distributionRate: 30 },
  { uid: 'u-kim-2', displayName: '김민수', email: 'minsu.b@namu.kr', role: 'employee', distributionRate: 20 },
  { uid: 'u-lee', displayName: '이서연', email: 'seoyeon@namu.kr', role: 'employee', distributionRate: 25 },
  { uid: 'u-park', displayName: '박지훈', email: 'jihoon@namu.kr', role: 'admin', distributionRate: 25, accountNumber: '110-444-999888' },
  { uid: 'u-short', displayName: '김철', email: 'cheol@namu.kr', role: 'employee', distributionRate: 0 },
  { uid: 'u-long', displayName: '김철수', email: 'cheolsu@namu.kr', role: 'employee', distributionRate: 0 },
  { uid: 'u-retired', displayName: '정퇴사', email: 'retired@namu.kr', role: 'employee', disabled: true, status: 'disabled', distributionRate: 0 },
];

console.log('\n=== NAMU 비용 부담자(Expense Payer) 17개 시나리오 회귀 테스트 ===\n');

// 1. 사원 선택 지출 등록 및 정산 반영
test('1. 사원 선택 지출 등록 시 UID 저장 및 해당 사원 정산 정확 반영', () => {
  const decoded = decodeExpensePayerValue('EMPLOYEE:u-lee', baseUsers);
  assert.equal(decoded.expensePayerType, 'EMPLOYEE');
  assert.equal(decoded.expensePayerId, 'u-lee');
  assert.equal(decoded.expensePayerName, '이서연');

  const tx: ExpensePayerTransactionLike = {
    id: 'tx-1',
    type: 'expense',
    category: '교통비',
    amount: 45000,
    date: '2026-04-05',
    status: 'completed',
    isActive: true,
    isDeleted: false,
    ...decoded,
  };

  const attr = resolveExpensePayerAttribution(tx, baseUsers, 'STANDARD_UID_ONLY');
  assert.equal(attr.status, 'EMPLOYEE_UID');
  assert.equal(attr.reimbursable, true);
  assert.equal(attr.employeeUid, 'u-lee');
  assert.equal(isExpenseAttributedToEmployee(tx, 'u-lee', baseUsers, 'STANDARD_UID_ONLY'), true);
  assert.equal(isExpenseAttributedToEmployee(tx, 'u-park', baseUsers, 'STANDARD_UID_ONLY'), false);
});

// 2. 미선택 상태 지출 저장 차단 (기본값 특정 사원 자동 선택 금지)
test('2. 비용 부담자 미선택 시 빈 값 유지 및 기본 사원 자동 선택 방지', () => {
  const options = buildExpensePayerOptions(baseUsers);
  assert.equal(options[0].value, '');
  assert.equal(options[0].label, '비용 부담자를 선택하세요');
  assert.equal(options[1].value, 'COMPANY');

  assert.equal(encodeExpensePayerValue('', ''), '');
  const decodedEmpty = decodeExpensePayerValue('', baseUsers);
  assert.equal(decodedEmpty.expensePayerType, '');
  assert.equal(decodedEmpty.expensePayerId, '');

  const isInvalidNewExpense = !decodedEmpty.expensePayerType || (decodedEmpty.expensePayerType === 'EMPLOYEE' && !decodedEmpty.expensePayerId);
  assert.equal(isInvalidNewExpense, true);
});

// 3. 사무소 공용자금 지출 (총지출 포함, 개인지출 환급 제외)
test('3. 사무소 공용자금(COMPANY) 지출은 bankAccount에 사원명이 있어도 개인환급 제외', () => {
  const tx: ExpensePayerTransactionLike = {
    id: 'tx-company',
    type: 'expense',
    category: '임대료',
    amount: 500000,
    date: '2026-04-02',
    bankAccount: '이서연 법인카드',
    expensePayerType: 'COMPANY',
    expensePayerId: null,
    status: 'completed',
    isActive: true,
    isDeleted: false,
  };

  for (const mode of ['STANDARD_UID_ONLY', 'TRANSITION_COMPAT'] as const) {
    const attr = resolveExpensePayerAttribution(tx, baseUsers, mode);
    assert.equal(attr.status, 'COMPANY');
    assert.equal(attr.reimbursable, false);
    assert.equal(isExpenseAttributedToEmployee(tx, 'u-lee', baseUsers, mode), false);
  }
  assert.equal(formatExpensePayerLabel(tx, baseUsers), '사무소 공용자금');
});

// 4. 기타 / 개인환급 제외
test('4. 기타/개인환급 제외(EXCLUDED) 지출은 모든 사원의 개인환급에서 제외', () => {
  const tx: ExpensePayerTransactionLike = {
    id: 'tx-excluded',
    type: 'expense',
    category: '기타경비',
    amount: 80000,
    date: '2026-04-03',
    bankAccount: '박지훈',
    expensePayerType: 'EXCLUDED',
    status: 'completed',
    isActive: true,
    isDeleted: false,
  };

  for (const mode of ['STANDARD_UID_ONLY', 'TRANSITION_COMPAT'] as const) {
    const attr = resolveExpensePayerAttribution(tx, baseUsers, mode);
    assert.equal(attr.status, 'EXCLUDED');
    assert.equal(attr.reimbursable, false);
    assert.equal(isExpenseAttributedToEmployee(tx, 'u-park', baseUsers, mode), false);
  }
  assert.equal(formatExpensePayerLabel(tx, baseUsers), '기타 / 개인환급 제외');
});

// 5. 동명이인 2명 사원 구분 및 중복 환급 방지
test('5. 동명이인 2명 사원 드롭다운 구분 표기 및 UID별 정확 분리', () => {
  const options = buildExpensePayerOptions(baseUsers);
  const kim1Opt = options.find((o) => o.payerId === 'u-kim-1');
  const kim2Opt = options.find((o) => o.payerId === 'u-kim-2');
  assert.ok(kim1Opt && kim2Opt);
  assert.notEqual(kim1Opt.label, kim2Opt.label);
  assert.ok(kim1Opt.label.includes('김민수') && kim1Opt.label.includes('팀장'));
  assert.ok(kim2Opt.label.includes('김민수') && kim2Opt.label.includes('사원'));

  const txKim2: ExpensePayerTransactionLike = {
    id: 'tx-homonym',
    type: 'expense',
    category: '출장비',
    amount: 120000,
    date: '2026-04-04',
    bankAccount: '김민수',
    expensePayerType: 'EMPLOYEE',
    expensePayerId: 'u-kim-2',
    expensePayerName: '김민수',
    status: 'completed',
  };

  assert.equal(isExpenseAttributedToEmployee(txKim2, 'u-kim-2', baseUsers, 'TRANSITION_COMPAT'), true);
  assert.equal(isExpenseAttributedToEmployee(txKim2, 'u-kim-1', baseUsers, 'TRANSITION_COMPAT'), false);

  const summary = buildEmployeeSettlementSummary({
    netProfit: 1000000,
    expenseTransactions: [txKim2],
    users: baseUsers,
    mode: 'TRANSITION_COMPAT',
  });
  const row1 = summary.employees.find((r) => r.uid === 'u-kim-1');
  const row2 = summary.employees.find((r) => r.uid === 'u-kim-2');
  assert.equal(row1?.personalExpenseAmount, 0);
  assert.equal(row2?.personalExpenseAmount, 120000);
  assert.equal(summary.totalPersonalExpense, 120000);
});

// 6. 사원 성명 변경 후에도 과거 지출의 동일 UID 귀속 유지
test('6. 사원 성명 변경 후에도 과거 거래가 동일 UID로 정확 귀속', () => {
  const renamedUsers = baseUsers.map((u) =>
    u.uid === 'u-lee' ? { ...u, displayName: '이서연(개명)' } : u
  );
  const historicalTx: ExpensePayerTransactionLike = {
    id: 'tx-renamed',
    type: 'expense',
    category: '사무용품',
    amount: 33000,
    date: '2026-03-15',
    bankAccount: '이서연',
    expensePayerType: 'EMPLOYEE',
    expensePayerId: 'u-lee',
    expensePayerName: '이서연',
    status: 'completed',
  };

  const attr = resolveExpensePayerAttribution(historicalTx, renamedUsers, 'STANDARD_UID_ONLY');
  assert.equal(attr.employeeUid, 'u-lee');
  assert.equal(attr.employeeName, '이서연(개명)');
  assert.equal(formatExpensePayerLabel(historicalTx, renamedUsers), '이서연(개명)');
});

// 7. 퇴사/비활성 사원: 수정 시 옵션 보존 및 해당 기간 정산 유지
test('7. 퇴사/비활성 사원 거래 수정 시 이력 옵션 보존 및 정산 집계 유지', () => {
  // 신규 등록 드롭다운에는 퇴사 사원 미노출
  const newOptions = buildExpensePayerOptions(baseUsers);
  assert.equal(newOptions.some((o) => o.payerId === 'u-retired'), false);

  // 기존 거래 수정 시 퇴사 사원 옵션 보존
  const editOptions = buildExpensePayerOptions(baseUsers, {
    expensePayerType: 'EMPLOYEE',
    expensePayerId: 'u-retired',
    expensePayerName: '정퇴사',
  });
  const retiredOpt = editOptions.find((o) => o.payerId === 'u-retired');
  assert.ok(retiredOpt);
  assert.equal(retiredOpt.isHistorical, true);
  assert.ok(retiredOpt.label.includes('퇴사/비활성'));

  const retiredTx: ExpensePayerTransactionLike = {
    id: 'tx-retired',
    type: 'expense',
    category: '접대비',
    amount: 75000,
    date: '2026-04-01',
    expensePayerType: 'EMPLOYEE',
    expensePayerId: 'u-retired',
    expensePayerName: '정퇴사',
    status: 'completed',
  };

  const summary = buildEmployeeSettlementSummary({
    netProfit: 1000000,
    expenseTransactions: [retiredTx],
    users: baseUsers,
    mode: 'STANDARD_UID_ONLY',
  });
  const retiredRow = summary.employees.find((r) => r.uid === 'u-retired');
  assert.ok(retiredRow);
  assert.equal(retiredRow.personalExpenseAmount, 75000);
  assert.equal(retiredRow.finalSettlementAmount, 75000);
});

// 8. 거래 등록자(createdById) != 비용 부담자(expensePayerId)
test('8. 등록자(createdById)가 달라도 비용 부담자(expensePayerId) 기준으로만 환급', () => {
  const tx: ExpensePayerTransactionLike = {
    id: 'tx-creator-diff',
    type: 'expense',
    category: '인지대',
    amount: 60000,
    date: '2026-04-06',
    createdById: 'u-park',
    createdByName: '박지훈',
    expensePayerType: 'EMPLOYEE',
    expensePayerId: 'u-lee',
    expensePayerName: '이서연',
    status: 'completed',
  };

  assert.equal(isExpenseAttributedToEmployee(tx, 'u-lee', baseUsers, 'STANDARD_UID_ONLY'), true);
  assert.equal(isExpenseAttributedToEmployee(tx, 'u-park', baseUsers, 'STANDARD_UID_ONLY'), false);

  // Legacy 거래에서 비용 부담자/계좌 미입력 시에도 등록자 기준 자동 귀속 금지
  const legacyNoPayer: ExpensePayerTransactionLike = {
    id: 'tx-creator-only',
    type: 'expense',
    category: '식대',
    amount: 15000,
    date: '2026-04-06',
    createdById: 'u-park',
    createdByName: '박지훈',
    bankAccount: '',
    status: 'completed',
  };
  assert.equal(isExpenseAttributedToEmployee(legacyNoPayer, 'u-park', baseUsers, 'TRANSITION_COMPAT'), false);
  assert.equal(resolveExpensePayerAttribution(legacyNoPayer, baseUsers, 'TRANSITION_COMPAT').status, 'UNIDENTIFIED');
});

// 9. 업무 및 구직자 지출 동기화 페이로드 보존
test('9. 업무·구직자 지출 항목 동기화 시 비용 부담자 UID와 계좌정보 함께 전달', () => {
  const merged = mergeExpensePayerForSync(
    {
      bankAccount: '신한 1234',
      expensePayerType: 'EMPLOYEE',
      expensePayerId: 'u-kim-1',
      expensePayerName: '김민수',
    },
    null
  );
  assert.equal(merged.bankAccount, '신한 1234');
  assert.equal(merged.expensePayerType, 'EMPLOYEE');
  assert.equal(merged.expensePayerId, 'u-kim-1');
  assert.equal(merged.expensePayerName, '김민수');
});

// 10. 반복 저장/재동기화 시 기존 확정 부담자 및 계좌정보 초기화 방지
test('10. 반복 저장·재동기화 시 빈 값 유입에도 기존 확정 부담자·계좌정보 유지', () => {
  const existing = {
    bankAccount: '우리카드 9988',
    expensePayerType: 'EMPLOYEE' as const,
    expensePayerId: 'u-lee',
    expensePayerName: '이서연',
  };
  const reSynced = mergeExpensePayerForSync(
    {
      bankAccount: '',
      expensePayerType: '',
      expensePayerId: '',
      expensePayerName: '',
    },
    existing
  );
  assert.equal(reSynced.bankAccount, '우리카드 9988');
  assert.equal(reSynced.expensePayerType, 'EMPLOYEE');
  assert.equal(reSynced.expensePayerId, 'u-lee');
  assert.equal(reSynced.expensePayerName, '이서연');

  // 명시적으로 공용자금으로 변경하면 ID/Name 정리
  const changedToCompany = mergeExpensePayerForSync(
    {
      bankAccount: '법인통장',
      expensePayerType: 'COMPANY',
    },
    existing
  );
  assert.equal(changedToCompany.bankAccount, '법인통장');
  assert.equal(changedToCompany.expensePayerType, 'COMPANY');
  assert.equal(changedToCompany.expensePayerId, null);
  assert.equal(changedToCompany.expensePayerName, null);
});

// 11. 삭제·취소·비활성·예정·비정상 금액 거래 제외
test('11. 삭제·취소·비활성·예정·0원 거래는 개인지출 환급에서 완전 제외', () => {
  const badTxs: ExpensePayerTransactionLike[] = [
    { id: 'b1', type: 'expense', amount: 10000, expensePayerType: 'EMPLOYEE', expensePayerId: 'u-lee', isDeleted: true },
    { id: 'b2', type: 'expense', amount: 10000, expensePayerType: 'EMPLOYEE', expensePayerId: 'u-lee', isActive: false },
    { id: 'b3', type: 'expense', amount: 10000, expensePayerType: 'EMPLOYEE', expensePayerId: 'u-lee', status: 'cancelled' },
    { id: 'b4', type: 'expense', amount: 10000, expensePayerType: 'EMPLOYEE', expensePayerId: 'u-lee', status: '취소' },
    { id: 'b5', type: 'expense', amount: 10000, expensePayerType: 'EMPLOYEE', expensePayerId: 'u-lee', status: 'pending' },
    { id: 'b6', type: 'expense', amount: 0, expensePayerType: 'EMPLOYEE', expensePayerId: 'u-lee', status: 'completed' },
    { id: 'b7', type: 'expense', amount: -5000, expensePayerType: 'EMPLOYEE', expensePayerId: 'u-lee', status: 'completed' },
  ];

  for (const tx of badTxs) {
    const attr = resolveExpensePayerAttribution(tx, baseUsers, 'TRANSITION_COMPAT');
    assert.equal(attr.status, 'INELIGIBLE_STATUS', `Expected INELIGIBLE_STATUS for ${tx.id}`);
    assert.equal(attr.reimbursable, false);
  }
});

// 12. 기존 bankAccount 데이터 불변 보존 (읽기 전용 보장)
test('12. 기존 bankAccount 보존 및 읽기 전용 검증의 원본 불변성', () => {
  const originalTx: ExpensePayerTransactionLike = {
    id: 'tx-legacy-keep',
    type: 'expense',
    category: '교통비',
    amount: 22000,
    date: '2026-04-07',
    bankAccount: '이 서 연',
    status: 'completed',
  };
  const snapshotBefore = JSON.stringify(originalTx);

  classifyLegacyExpensePayerMatch(originalTx, baseUsers);
  buildLegacyVsStandardPayerAuditReport([originalTx], baseUsers);
  buildEmployeeSettlementSummary({
    netProfit: 100000,
    expenseTransactions: [originalTx],
    users: baseUsers,
    mode: 'TRANSITION_COMPAT',
  });

  assert.equal(JSON.stringify(originalTx), snapshotBefore);
});

// 13. 기존 거래 매칭 6개 분류 정확성 + 미확인 지출 건수/합계
test('13. 기존 지출 매칭 6개 분류(유지/정확일치/공백제거/부분일치/복수일치/미일치) 및 미확인 집계', () => {
  const txs: ExpensePayerTransactionLike[] = [
    { id: 'm1', type: 'expense', category: '비품', amount: 10000, date: '2026-04-01', bankAccount: '이서연', expensePayerType: 'EMPLOYEE', expensePayerId: 'u-lee' },
    { id: 'm2', type: 'expense', category: '비품', amount: 20000, date: '2026-04-02', bankAccount: '이서연' },
    { id: 'm3', type: 'expense', category: '비품', amount: 30000, date: '2026-04-03', bankAccount: '이 서 연' },
    { id: 'm4', type: 'expense', category: '비품', amount: 40000, date: '2026-04-04', bankAccount: '이서연 개인카드' },
    { id: 'm5', type: 'expense', category: '비품', amount: 50000, date: '2026-04-05', bankAccount: '김민수' }, // homonym 2명
    { id: 'm6', type: 'expense', category: '비품', amount: 60000, date: '2026-04-06', bankAccount: '알수없는카드' },
  ];

  const r1 = classifyLegacyExpensePayerMatch(txs[0], baseUsers);
  const r2 = classifyLegacyExpensePayerMatch(txs[1], baseUsers);
  const r3 = classifyLegacyExpensePayerMatch(txs[2], baseUsers);
  const r4 = classifyLegacyExpensePayerMatch(txs[3], baseUsers);
  const r5 = classifyLegacyExpensePayerMatch(txs[4], baseUsers);
  const r6 = classifyLegacyExpensePayerMatch(txs[5], baseUsers);

  assert.equal(r1.matchCategory, 'KEEP_EXISTING_ID');
  assert.equal(r1.disposition, '유지');
  assert.equal(r2.matchCategory, 'EXACT_NAME_MATCH');
  assert.equal(r2.disposition, '매칭 후보');
  assert.equal(r3.matchCategory, 'TRIMMED_SPACE_EXACT_MATCH');
  assert.equal(r3.disposition, '매칭 후보');
  assert.equal(r4.matchCategory, 'PARTIAL_MATCH');
  assert.equal(r4.disposition, '확인 필요');
  assert.equal(r5.matchCategory, 'MULTIPLE_MATCH');
  assert.equal(r5.disposition, '확인 필요');
  assert.equal(r5.candidateUsers.length, 2);
  assert.equal(r6.matchCategory, 'NO_MATCH');
  assert.equal(r6.disposition, '확인 필요');

  const unidentified = summarizeUnidentifiedExpenses(txs, baseUsers);
  assert.equal(unidentified.count, 5);
  assert.equal(unidentified.totalAmount, 20000 + 30000 + 40000 + 50000 + 60000);
});

// 14. 동명이인·부분일치('김철' vs '김철수') 중복 환급 0원 보장
test('14. 동명이인 및 부분일치(김철 vs 김철수)에서 복수 사원 중복 환급 완전 방지', () => {
  const homonymLegacyTx: ExpensePayerTransactionLike = {
    id: 'dup-homonym',
    type: 'expense',
    category: '식대',
    amount: 50000,
    date: '2026-04-08',
    bankAccount: '김민수',
    status: 'completed',
  };
  const substringLegacyTx: ExpensePayerTransactionLike = {
    id: 'dup-substring',
    type: 'expense',
    category: '식대',
    amount: 40000,
    date: '2026-04-08',
    bankAccount: '김철수 카드',
    status: 'completed',
  };

  const summary = buildEmployeeSettlementSummary({
    netProfit: 0,
    expenseTransactions: [homonymLegacyTx, substringLegacyTx],
    users: baseUsers,
    mode: 'TRANSITION_COMPAT',
  });
  // 두 거래 모두 2명 이상 후보 일치이므로 누구에게도 이중 환급되지 않고 보류(0원)
  assert.equal(summary.totalPersonalExpense, 0);
  assert.equal(summary.unidentifiedExpenseCount, 2);
  assert.equal(summary.unidentifiedExpenseAmount, 90000);
});

// 15 & 16. 대시보드 vs 재무관리 vs PDF/Excel 100% 일치 검증
test('15-16. 대시보드 · 재무관리 · PDF/Excel 정산 금액 100% 일치', () => {
  const netProfit = 2345678;
  const txs: ExpensePayerTransactionLike[] = [
    { id: 's1', type: 'expense', category: '교통비', amount: 35000, date: '2026-04-01', expensePayerType: 'EMPLOYEE', expensePayerId: 'u-lee', expensePayerName: '이서연' },
    { id: 's2', type: 'expense', category: '인지대', amount: 15000, date: '2026-04-02', expensePayerType: 'EMPLOYEE', expensePayerId: 'u-lee', expensePayerName: '이서연' },
    { id: 's3', type: 'expense', category: '임대료', amount: 800000, date: '2026-04-03', bankAccount: '이서연', expensePayerType: 'COMPANY' },
    { id: 's4', type: 'expense', category: '식대', amount: 18000, date: '2026-04-04', bankAccount: '박지훈' }, // legacy unique match in TRANSITION_COMPAT
  ];

  // FinanceManagement & PDF/Excel shared summary
  const summary = buildEmployeeSettlementSummary({
    netProfit,
    expenseTransactions: txs,
    users: baseUsers,
    mode: 'TRANSITION_COMPAT',
  });

  // Dashboard calculation for u-lee (uses isExpenseAttributedToEmployee + calculateEmployeeSettlementAmounts)
  const leeDashboardExpense = txs
    .filter((tx) => isExpenseAttributedToEmployee(tx, 'u-lee', baseUsers, 'TRANSITION_COMPAT'))
    .reduce((sum, tx) => sum + Math.abs(Number(tx.amount) || 0), 0);
  const leeDashboardCalc = calculateEmployeeSettlementAmounts(netProfit, 25, leeDashboardExpense);

  const leeSummaryRow = summary.employees.find((r) => r.uid === 'u-lee');
  assert.ok(leeSummaryRow);
  assert.equal(leeDashboardExpense, 50000);
  assert.equal(leeDashboardCalc.baseSettlementAmount, leeSummaryRow.baseSettlementAmount);
  assert.equal(leeDashboardCalc.personalExpenseAmount, leeSummaryRow.personalExpenseAmount);
  assert.equal(leeDashboardCalc.finalSettlementAmount, leeSummaryRow.finalSettlementAmount);

  // isExpenseMatchedToUser wrapper agrees with isExpenseAttributedToEmployee
  assert.equal(isExpenseMatchedToUser(txs[0], baseUsers[2], baseUsers, 'TRANSITION_COMPAT'), true);
  assert.equal(isExpenseMatchedToUser(txs[2], baseUsers[2], baseUsers, 'TRANSITION_COMPAT'), false);

  // Unidentified legacy tx exposed accurately on summary
  assert.equal(summary.unidentifiedExpenseCount, 1);
  assert.equal(summary.unidentifiedExpenseAmount, 18000);
});

// 17. 비사업비용 제외 + 사원별/월별 기존 vs 신규 차액표 및 통합 Audit 연동
test('17. 환불·내부자금이동·정산지급 제외 및 사원별/월별 기존 vs 신규 차액표 정확성', () => {
  const txs: ExpensePayerTransactionLike[] = [
    // 비사업비용 4종 (모두 개인환급 제외되어야 함)
    { id: 'nb1', type: 'expense', category: '수임료 환불', amount: 300000, date: '2026-04-01', bankAccount: '이서연', expensePayerType: 'EMPLOYEE', expensePayerId: 'u-lee' },
    { id: 'nb2', type: 'expense', category: '내부 자금 이동', amount: 500000, date: '2026-04-02', bankAccount: '이서연', expensePayerType: 'EMPLOYEE', expensePayerId: 'u-lee' },
    { id: 'nb3', type: 'expense', category: '개인지출 환급', amount: 120000, date: '2026-04-03', bankAccount: '이서연', expensePayerType: 'EMPLOYEE', expensePayerId: 'u-lee' },
    { id: 'nb4', type: 'expense', category: '수익 배분 지급', amount: 400000, date: '2026-04-04', bankAccount: '박지훈', expensePayerType: 'EMPLOYEE', expensePayerId: 'u-park' },
    // 정상 사업지출
    { id: 'ok1', type: 'expense', category: '교통비', amount: 25000, date: '2026-03-10', bankAccount: '이서연' }, // legacy matched, standard unidentified
    { id: 'ok2', type: 'expense', category: '사무용품', amount: 40000, date: '2026-04-10', bankAccount: '법인카드', expensePayerType: 'EMPLOYEE', expensePayerId: 'u-lee', expensePayerName: '이서연' },
    { id: 'ok3', type: 'expense', category: '회식비', amount: 100000, date: '2026-04-12', bankAccount: '김민수' }, // legacy double-counted to both homonyms = 200,000; standard = 0
  ];

  // 비사업비용 4종 모두 NON_BUSINESS_EXCLUDED
  for (const nb of txs.slice(0, 4)) {
    const attr = resolveExpensePayerAttribution(nb, baseUsers, 'TRANSITION_COMPAT');
    assert.equal(attr.status, 'NON_BUSINESS_EXCLUDED', `Expected NON_BUSINESS_EXCLUDED for ${nb.id}`);
    assert.equal(attr.reimbursable, false);
  }

  const payerAudit = buildLegacyVsStandardPayerAuditReport(txs, baseUsers);
  assert.equal(payerAudit.totalBusinessExpenses, 3);
  assert.equal(payerAudit.unidentifiedCount, 2);
  assert.equal(payerAudit.unidentifiedAmount, 125000);

  // 사원별 차액: u-lee (기존 25,000 vs 신규 40,000 => +15,000)
  const leeDiff = payerAudit.employeeDiffs.find((d) => d.uid === 'u-lee');
  assert.ok(leeDiff);
  assert.equal(leeDiff.legacyPersonalExpense, 25000);
  assert.equal(leeDiff.standardPersonalExpense, 40000);
  assert.equal(leeDiff.diffPersonalExpense, 15000);

  // 동명이인 u-kim-1, u-kim-2: 기존 방식은 각각 100,000 (이중 집계), 신규 UID는 0 => 각각 -100,000
  const kim1Diff = payerAudit.employeeDiffs.find((d) => d.uid === 'u-kim-1');
  const kim2Diff = payerAudit.employeeDiffs.find((d) => d.uid === 'u-kim-2');
  assert.equal(kim1Diff?.legacyPersonalExpense, 100000);
  assert.equal(kim1Diff?.standardPersonalExpense, 0);
  assert.equal(kim2Diff?.legacyPersonalExpense, 100000);
  assert.equal(kim2Diff?.standardPersonalExpense, 0);

  // 월별 차액 검증
  const april = payerAudit.monthlyDiffs.find((m) => m.month === '2026-04');
  const march = payerAudit.monthlyDiffs.find((m) => m.month === '2026-03');
  assert.ok(april && march);
  assert.equal(april.legacyTotalPersonalExpense, 200000);
  assert.equal(april.standardTotalPersonalExpense, 40000);
  assert.equal(april.diffPersonalExpense, -160000);
  assert.equal(april.unidentifiedCount, 1);
  assert.equal(april.unidentifiedAmount, 100000);
  assert.equal(march.legacyTotalPersonalExpense, 25000);
  assert.equal(march.standardTotalPersonalExpense, 0);
  assert.equal(march.unidentifiedCount, 1);

  // runFinanceDataAudit 통합 검증에서도 payerAudit 포함 확인
  const fullAudit = runFinanceDataAudit({
    transactions: txs as any[],
    receivables: [],
    tasks: [],
    jobSeekers: [],
    users: baseUsers as any[],
    startDate: '',
    endDate: '',
    todayKst: '2026-04-30',
  });
  assert.equal(fullAudit.payerAudit.totalBusinessExpenses, 3);
  assert.equal(fullAudit.payerAudit.unidentifiedCount, 2);
});

console.log(`\n결과: ${passed} passed, ${failed} failed\n`);
if (failed > 0) {
  process.exit(1);
}
