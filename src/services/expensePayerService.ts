import { ExpensePayerType } from '../types/finance';

export interface ExpensePayerUser {
  uid: string;
  displayName?: string;
  name?: string;
  email?: string;
  role?: string;
  status?: string;
  disabled?: boolean;
  approved?: boolean;
  distributionRate?: number;
  bankName?: string;
  accountNumber?: string;
  isTestAccount?: boolean;
}

export interface ExpensePayerTransactionLike {
  id?: string;
  type?: string;
  category?: string;
  amount?: number;
  date?: string;
  depositDate?: string;
  bankAccount?: string;
  memo?: string;
  status?: string;
  isDeleted?: boolean;
  isActive?: boolean;
  incomeType?: string;
  expenseType?: string;
  expensePayerType?: ExpensePayerType | '' | null;
  expensePayerId?: string | null;
  expensePayerName?: string | null;
  createdById?: string;
  createdByName?: string;
  isRefund?: boolean;
  transactionSubType?: string;
}

export interface ExpensePayerOption {
  value: string; // '' | 'COMPANY' | 'EXCLUDED' | `EMPLOYEE:${uid}`
  label: string;
  payerType: ExpensePayerType | '';
  payerId?: string;
  payerName?: string;
  isHistorical?: boolean;
}

export type ExpenseAttributionStatus =
  | 'EMPLOYEE_UID'
  | 'EMPLOYEE_LEGACY_COMPAT'
  | 'COMPANY'
  | 'EXCLUDED'
  | 'NON_BUSINESS_EXCLUDED'
  | 'INELIGIBLE_STATUS'
  | 'UNIDENTIFIED';

export interface ExpenseAttributionResult {
  status: ExpenseAttributionStatus;
  reimbursable: boolean;
  employeeUid: string | null;
  employeeName: string | null;
  isLegacyUnconfirmed: boolean;
  reason?: string;
}

export type LegacyPayerMatchCategory =
  | 'KEEP_EXISTING_ID'          // 기존 비용 부담자 ID 등록 거래 -> 유지
  | 'EXACT_NAME_MATCH'          // 성명 정확히 일치 -> 매칭 후보
  | 'TRIMMED_SPACE_EXACT_MATCH' // 공백 제거 후 성명 정확히 일치 -> 매칭 후보
  | 'PARTIAL_MATCH'             // 부분 일치 -> 확인 필요
  | 'MULTIPLE_MATCH'            // 복수 사원 일치 -> 확인 필요
  | 'NO_MATCH';                 // 일치 사원 없음 -> 확인 필요

export type LegacyPayerMatchDisposition = '유지' | '매칭 후보' | '확인 필요';

export interface LegacyExpensePayerMatchResult {
  txId: string;
  date: string;
  month: string;
  category: string;
  amount: number;
  bankAccount: string;
  memo: string;
  matchCategory: LegacyPayerMatchCategory;
  disposition: LegacyPayerMatchDisposition;
  candidateUsers: Array<{ uid: string; displayName: string }>;
  existingPayerType?: ExpensePayerType | '';
  existingPayerId?: string;
  existingPayerName?: string;
  reason: string;
}

export interface EmployeeSettlementDiffRow {
  uid: string;
  displayName: string;
  disabled: boolean;
  distributionRate: number;
  legacyPersonalExpense: number;
  standardPersonalExpense: number;
  diffPersonalExpense: number;
  legacyExpenseCount: number;
  standardExpenseCount: number;
}

export interface MonthlySettlementDiffRow {
  month: string;
  legacyTotalPersonalExpense: number;
  standardTotalPersonalExpense: number;
  diffPersonalExpense: number;
  unidentifiedCount: number;
  unidentifiedAmount: number;
}

export interface LegacyVsStandardPayerAuditReport {
  totalBusinessExpenses: number;
  totalBusinessExpenseAmount: number;
  unidentifiedCount: number;
  unidentifiedAmount: number;
  categoryCounts: Record<LegacyPayerMatchCategory, number>;
  dispositionCounts: Record<LegacyPayerMatchDisposition, number>;
  items: LegacyExpensePayerMatchResult[];
  employeeDiffs: EmployeeSettlementDiffRow[];
  monthlyDiffs: MonthlySettlementDiffRow[];
}

export type ExpenseSettlementMode = 'STANDARD_UID_ONLY' | 'TRANSITION_COMPAT';

const ROLE_LABELS: Record<string, string> = {
  admin: '관리자',
  manager: '팀장',
  employee: '사원',
};

const NON_REIMBURSABLE_CATEGORY_KEYWORDS = [
  '환불',
  '매출조정',
  '내부 자금 이동',
  '내부자금이동',
  '자금이동',
  '자금 이동',
  '계좌이체(내부)',
  '개인지출 환급',
  '지출정산 지급',
  '정산금 지급',
  '수익 배분',
  '수익배분',
];

export function isUserDisabled(u: ExpensePayerUser): boolean {
  return Boolean(u.disabled) || u.status === 'disabled';
}

export function getUserDisplayName(u: ExpensePayerUser): string {
  return (u.displayName || u.name || '').trim();
}

function maskEmailPrefix(email?: string): string {
  if (!email) return '';
  const local = email.split('@')[0] || '';
  if (local.length <= 2) return local;
  return `${local.slice(0, 2)}***`;
}

/**
 * Encodes payer selection into a single `<select>` value string.
 */
export function encodeExpensePayerValue(
  payerType?: ExpensePayerType | '' | null,
  payerId?: string | null
): string {
  if (payerType === 'COMPANY') return 'COMPANY';
  if (payerType === 'EXCLUDED') return 'EXCLUDED';
  if (payerType === 'EMPLOYEE' && payerId) return `EMPLOYEE:${payerId}`;
  return '';
}

/**
 * Decodes `<select>` value string into structured payer fields.
 */
export function decodeExpensePayerValue(
  value: string,
  users: ExpensePayerUser[],
  fallbackName?: string | null
): {
  expensePayerType: ExpensePayerType | '';
  expensePayerId: string;
  expensePayerName: string;
} {
  if (value === 'COMPANY') {
    return { expensePayerType: 'COMPANY', expensePayerId: '', expensePayerName: '' };
  }
  if (value === 'EXCLUDED') {
    return { expensePayerType: 'EXCLUDED', expensePayerId: '', expensePayerName: '' };
  }
  if (value.startsWith('EMPLOYEE:')) {
    const uid = value.slice('EMPLOYEE:'.length);
    const found = users.find((u) => u.uid === uid);
    const resolvedName = (found ? getUserDisplayName(found) : '') || (fallbackName || '').trim();
    return {
      expensePayerType: 'EMPLOYEE',
      expensePayerId: uid,
      expensePayerName: resolvedName,
    };
  }
  return { expensePayerType: '', expensePayerId: '', expensePayerName: '' };
}

/**
 * Formats a human-readable label for displaying saved expense payer in tables/lists.
 */
export function formatExpensePayerLabel(
  tx: ExpensePayerTransactionLike,
  users?: ExpensePayerUser[]
): string {
  if (tx.expensePayerType === 'COMPANY') return '사무소 공용자금';
  if (tx.expensePayerType === 'EXCLUDED') return '기타 / 개인환급 제외';
  if (tx.expensePayerType === 'EMPLOYEE' && tx.expensePayerId) {
    const found = users?.find((u) => u.uid === tx.expensePayerId);
    const name = (found ? getUserDisplayName(found) : '') || (tx.expensePayerName || '').trim() || '사원';
    if (found && isUserDisabled(found)) {
      return `${name} (비활성)`;
    }
    return name;
  }
  return '미확인';
}

/**
 * Pure helper for task/job-seeker fee re-synchronization:
 * Preserves existing confirmed expensePayer* and bankAccount values when incoming values are empty,
 * so repeated saves never wipe confirmed expense payer data.
 */
export function mergeExpensePayerForSync(
  incoming: {
    bankAccount?: string;
    expensePayerType?: ExpensePayerType | '' | null;
    expensePayerId?: string | null;
    expensePayerName?: string | null;
  },
  existing?: {
    bankAccount?: string;
    expensePayerType?: ExpensePayerType | '' | null;
    expensePayerId?: string | null;
    expensePayerName?: string | null;
  } | null
): {
  bankAccount: string;
  expensePayerType?: ExpensePayerType;
  expensePayerId?: string | null;
  expensePayerName?: string | null;
} {
  const bankAccount =
    incoming.bankAccount && incoming.bankAccount.trim()
      ? incoming.bankAccount.trim()
      : existing?.bankAccount || '';

  const incomingType = incoming.expensePayerType || '';
  const existingType = existing?.expensePayerType || '';
  const resolvedType = (incomingType || existingType) as ExpensePayerType | '';

  if (!resolvedType) {
    return { bankAccount };
  }

  if (resolvedType === 'EMPLOYEE') {
    const resolvedId = (incomingType ? incoming.expensePayerId : existing?.expensePayerId) || null;
    const resolvedName = (incomingType ? incoming.expensePayerName : existing?.expensePayerName) || null;
    return {
      bankAccount,
      expensePayerType: 'EMPLOYEE',
      expensePayerId: resolvedId,
      expensePayerName: resolvedName,
    };
  }

  return {
    bankAccount,
    expensePayerType: resolvedType,
    expensePayerId: null,
    expensePayerName: null,
  };
}

/**
 * Builds dropdown options for the Expense Payer selector:
 * - Unselected placeholder ("비용 부담자를 선택하세요") — never pre-selects a specific employee
 * - 사무소 공용자금
 * - Active registered employees (with minimal disambiguator if homonyms exist)
 * - Preserved historical option if editing a transaction belonging to a retired/disabled/deleted employee
 * - 기타 / 개인환급 제외
 */
export function buildExpensePayerOptions(
  users: ExpensePayerUser[],
  current?: {
    expensePayerType?: ExpensePayerType | '' | null;
    expensePayerId?: string | null;
    expensePayerName?: string | null;
  }
): ExpensePayerOption[] {
  const activeUsers = (users || [])
    .filter((u) => u && u.uid && !isUserDisabled(u))
    .slice()
    .sort((a, b) => getUserDisplayName(a).localeCompare(getUserDisplayName(b), 'ko-KR'));

  // Count trimmed names across active users to detect homonyms
  const nameCounts = new Map<string, number>();
  for (const u of activeUsers) {
    const n = getUserDisplayName(u);
    if (n) nameCounts.set(n, (nameCounts.get(n) || 0) + 1);
  }

  const options: ExpensePayerOption[] = [
    { value: '', label: '비용 부담자를 선택하세요', payerType: '' },
    { value: 'COMPANY', label: '사무소 공용자금', payerType: 'COMPANY' },
  ];

  for (const u of activeUsers) {
    const name = getUserDisplayName(u) || '이름 미등록';
    const isDuplicateName = (nameCounts.get(name) || 0) > 1;
    let label = name;
    if (isDuplicateName) {
      const rolePart = u.role ? ROLE_LABELS[u.role] || u.role : '';
      const emailPart = maskEmailPrefix(u.email);
      const hint = [rolePart, emailPart].filter(Boolean).join(' · ') || u.uid.slice(0, 6);
      label = `${name} (${hint})`;
    }
    options.push({
      value: `EMPLOYEE:${u.uid}`,
      label,
      payerType: 'EMPLOYEE',
      payerId: u.uid,
      payerName: name,
    });
  }

  // Preserve retired/disabled/deleted employee on edit so historical payer info is never lost
  if (current?.expensePayerType === 'EMPLOYEE' && current.expensePayerId) {
    const alreadyPresent = options.some((o) => o.payerId === current.expensePayerId);
    if (!alreadyPresent) {
      const inactiveMatch = (users || []).find((u) => u.uid === current.expensePayerId);
      const histName =
        (inactiveMatch ? getUserDisplayName(inactiveMatch) : '') ||
        (current.expensePayerName || '').trim() ||
        '이전 사원';
      options.push({
        value: `EMPLOYEE:${current.expensePayerId}`,
        label: `${histName} (퇴사/비활성)`,
        payerType: 'EMPLOYEE',
        payerId: current.expensePayerId,
        payerName: histName,
        isHistorical: true,
      });
    }
  }

  options.push({
    value: 'EXCLUDED',
    label: '기타 / 개인환급 제외',
    payerType: 'EXCLUDED',
  });

  return options;
}

/**
 * Determines whether a transaction is ineligible due to deleted, cancelled, inactive, or pending status.
 */
export function isExpenseIneligibleStatus(tx: ExpensePayerTransactionLike): boolean {
  if (!tx) return true;
  if (tx.isDeleted === true || tx.isActive === false) return true;
  const st = String(tx.status || '').trim().toLowerCase();
  if (st === 'cancelled' || st === 'canceled' || st === '취소' || st === 'cancel' || st === 'deleted' || st === 'pending') {
    return true;
  }
  const amt = Number(tx.amount);
  if (!Number.isFinite(amt) || amt <= 0) return true;
  return false;
}

/**
 * Determines whether a transaction is a non-business expense that must NOT be auto-attributed
 * as a general business expense reimbursement (customer refund, internal fund transfer,
 * personal expense reimbursement payout, profit distribution payout).
 */
export function isNonReimbursableExpenseCategory(tx: ExpensePayerTransactionLike): boolean {
  const typeLower = String(tx.type || '').trim().toLowerCase();
  if (typeLower === 'refund' || tx.isRefund === true || tx.transactionSubType === 'refund') {
    return true;
  }
  if (tx.incomeType === '환불/매출조정' || tx.expenseType === '환불/매출조정') {
    return true;
  }

  const category = String(tx.category || '').trim();
  for (const kw of NON_REIMBURSABLE_CATEGORY_KEYWORDS) {
    if (category.includes(kw)) return true;
  }

  return false;
}

/**
 * Evaluates legacy string-based matching against bankAccount (read-only analysis + optional compat fallback).
 * Strictly NEVER inspects createdById/createdByName/memo.
 */
function matchLegacyBankAccountUsers(
  bankAccount: string,
  users: ExpensePayerUser[]
): {
  exactNameMatches: ExpensePayerUser[];
  trimmedSpaceExactMatches: ExpensePayerUser[];
  partialMatches: ExpensePayerUser[];
  accountNumberMatches: ExpensePayerUser[];
} {
  const raw = bankAccount.trim();
  const noSpaceLower = raw.replace(/\s+/g, '').toLowerCase();
  const bankDigits = raw.replace(/[^0-9]/g, '');

  const exactNameMatches: ExpensePayerUser[] = [];
  const trimmedSpaceExactMatches: ExpensePayerUser[] = [];
  const partialMatches: ExpensePayerUser[] = [];
  const accountNumberMatches: ExpensePayerUser[] = [];

  if (!raw) {
    return { exactNameMatches, trimmedSpaceExactMatches, partialMatches, accountNumberMatches };
  }

  for (const u of users) {
    const name = getUserDisplayName(u);
    const nameNoSpaceLower = name.replace(/\s+/g, '').toLowerCase();
    const userDigits = (u.accountNumber || '').replace(/[^0-9]/g, '');

    if (name && raw === name) {
      exactNameMatches.push(u);
      continue;
    }

    if (nameNoSpaceLower.length >= 2 && noSpaceLower === nameNoSpaceLower) {
      trimmedSpaceExactMatches.push(u);
      continue;
    }

    if (userDigits.length >= 6 && bankDigits.length >= 6 && bankDigits.includes(userDigits)) {
      accountNumberMatches.push(u);
      continue;
    }

    if (
      nameNoSpaceLower.length >= 2 &&
      (noSpaceLower.includes(nameNoSpaceLower) || nameNoSpaceLower.includes(noSpaceLower))
    ) {
      partialMatches.push(u);
    }
  }

  return { exactNameMatches, trimmedSpaceExactMatches, partialMatches, accountNumberMatches };
}

/**
 * Single Source of Truth for attributing an expense transaction to an employee (or excluding it).
 *
 * - In `STANDARD_UID_ONLY` mode:
 *   ONLY confirmed business expenses with `expensePayerType === 'EMPLOYEE'` and valid `expensePayerId`
 *   are attributed to that exact UID. Legacy records without `expensePayerType` return `UNIDENTIFIED`
 *   and are NEVER attributed via bankAccount/memo/creator substring matching.
 *
 * - In `TRANSITION_COMPAT` mode:
 *   1. All new/migrated transactions with `expensePayerType` strictly follow UID / COMPANY / EXCLUDED rules.
 *   2. Non-business expenses (refunds, internal transfers, payout disbursements) & ineligible statuses are strictly excluded.
 *   3. Untouched legacy transactions without `expensePayerType` fall back to UNIQUE legacy `bankAccount` match
 *      (never allowing multi-employee double reimbursement!) and mark `isLegacyUnconfirmed: true`.
 */
export function resolveExpensePayerAttribution(
  tx: ExpensePayerTransactionLike,
  users: ExpensePayerUser[],
  mode: ExpenseSettlementMode = 'STANDARD_UID_ONLY'
): ExpenseAttributionResult {
  if (isExpenseIneligibleStatus(tx)) {
    return {
      status: 'INELIGIBLE_STATUS',
      reimbursable: false,
      employeeUid: null,
      employeeName: null,
      isLegacyUnconfirmed: false,
      reason: '예정·취소·삭제·비활성 또는 비정상 금액 거래',
    };
  }

  const typeLower = String(tx.type || '').trim().toLowerCase();
  if (typeLower && typeLower !== 'expense') {
    return {
      status: 'NON_BUSINESS_EXCLUDED',
      reimbursable: false,
      employeeUid: null,
      employeeName: null,
      isLegacyUnconfirmed: false,
      reason: '지출 거래가 아님',
    };
  }

  if (isNonReimbursableExpenseCategory(tx)) {
    return {
      status: 'NON_BUSINESS_EXCLUDED',
      reimbursable: false,
      employeeUid: null,
      employeeName: null,
      isLegacyUnconfirmed: false,
      reason: '환불·내부자금이동·정산지급 등 일반 사업비용 개인환급 제외 항목',
    };
  }

  // Explicit structured payer fields take absolute precedence in ALL modes
  if (tx.expensePayerType === 'COMPANY') {
    return {
      status: 'COMPANY',
      reimbursable: false,
      employeeUid: null,
      employeeName: null,
      isLegacyUnconfirmed: false,
      reason: '사무소 공용자금 지출',
    };
  }

  if (tx.expensePayerType === 'EXCLUDED') {
    return {
      status: 'EXCLUDED',
      reimbursable: false,
      employeeUid: null,
      employeeName: null,
      isLegacyUnconfirmed: false,
      reason: '기타 / 개인환급 제외',
    };
  }

  if (tx.expensePayerType === 'EMPLOYEE' && tx.expensePayerId && tx.expensePayerId.trim()) {
    const uid = tx.expensePayerId.trim();
    const matchedUser = users.find((u) => u.uid === uid);
    const resolvedName =
      (matchedUser ? getUserDisplayName(matchedUser) : '') ||
      (tx.expensePayerName || '').trim() ||
      '미등록 사원';
    return {
      status: 'EMPLOYEE_UID',
      reimbursable: true,
      employeeUid: uid,
      employeeName: resolvedName,
      isLegacyUnconfirmed: false,
    };
  }

  // Legacy transaction with no structured expensePayerType / expensePayerId
  if (mode === 'STANDARD_UID_ONLY') {
    return {
      status: 'UNIDENTIFIED',
      reimbursable: false,
      employeeUid: null,
      employeeName: null,
      isLegacyUnconfirmed: true,
      reason: '비용 부담자 미확인 기존 거래 (UID 미등록)',
    };
  }

  // TRANSITION_COMPAT: preserve legacy bankAccount matching ONLY when uniquely resolved (zero double-reimbursement)
  const bankAcc = (tx.bankAccount || '').trim();
  if (!bankAcc) {
    return {
      status: 'UNIDENTIFIED',
      reimbursable: false,
      employeeUid: null,
      employeeName: null,
      isLegacyUnconfirmed: true,
      reason: '비용 부담자 및 계좌/카드정보 미입력 기존 거래',
    };
  }

  const m = matchLegacyBankAccountUsers(bankAcc, users);
  const candidatePool =
    m.exactNameMatches.length > 0
      ? m.exactNameMatches
      : m.trimmedSpaceExactMatches.length > 0
      ? m.trimmedSpaceExactMatches
      : m.accountNumberMatches.length > 0
      ? m.accountNumberMatches
      : m.partialMatches;

  if (candidatePool.length === 1) {
    const owner = candidatePool[0];
    return {
      status: 'EMPLOYEE_LEGACY_COMPAT',
      reimbursable: true,
      employeeUid: owner.uid,
      employeeName: getUserDisplayName(owner) || '사원',
      isLegacyUnconfirmed: true,
      reason: '기존 계좌/카드정보 임시 호환 매칭 (UID 전환 전)',
    };
  }

  return {
    status: 'UNIDENTIFIED',
    reimbursable: false,
    employeeUid: null,
    employeeName: null,
    isLegacyUnconfirmed: true,
    reason:
      candidatePool.length > 1
        ? '복수 사원 일치로 자동 귀속 보류 (이중 환급 방지)'
        : '일치 사원 없음 (비용 부담자 미확인)',
  };
}

/**
 * Common helper used by Dashboard (revenue card & detail modal), FinanceManagement, and PDF/Excel reports
 * to check if a transaction belongs to a specific employee UID.
 */
export function isExpenseAttributedToEmployee(
  tx: ExpensePayerTransactionLike,
  targetUid: string,
  allUsers: ExpensePayerUser[],
  mode: ExpenseSettlementMode = 'TRANSITION_COMPAT'
): boolean {
  if (!targetUid) return false;
  const attribution = resolveExpensePayerAttribution(tx, allUsers, mode);
  return attribution.reimbursable && attribution.employeeUid === targetUid;
}

/**
 * Shared calculation formula for employee settlement (Section 6):
 * - baseSettlementAmount = Math.floor(netProfit * (rate / 100))
 * - finalSettlementAmount = baseSettlementAmount + personalExpenseAmount
 * (Display formatting / 100-won floor truncation is handled separately in presentation layer.)
 */
export function calculateEmployeeSettlementAmounts(
  netProfit: number,
  distributionRate: number,
  personalExpenseAmount: number
): {
  baseSettlementExact: number;
  baseSettlementAmount: number;
  personalExpenseAmount: number;
  finalSettlementAmount: number;
} {
  const safeRate =
    typeof distributionRate === 'number' && Number.isFinite(distributionRate) ? distributionRate : 0;
  const baseSettlementExact = netProfit * (safeRate / 100);
  const baseSettlementAmount = Math.floor(baseSettlementExact);
  const safePersonal = Number.isFinite(personalExpenseAmount) ? personalExpenseAmount : 0;
  return {
    baseSettlementExact,
    baseSettlementAmount,
    personalExpenseAmount: safePersonal,
    finalSettlementAmount: baseSettlementAmount + safePersonal,
  };
}

/**
 * Counts unidentified (unconfirmed payer) business expense transactions for FinanceManagement Settlement & Audit UI.
 */
export function summarizeUnidentifiedExpenses(
  expenseTransactions: ExpensePayerTransactionLike[],
  users: ExpensePayerUser[]
): {
  count: number;
  totalAmount: number;
  items: ExpensePayerTransactionLike[];
} {
  const items: ExpensePayerTransactionLike[] = [];
  let totalAmount = 0;

  for (const tx of expenseTransactions) {
    const attr = resolveExpensePayerAttribution(tx, users, 'STANDARD_UID_ONLY');
    if (attr.status === 'UNIDENTIFIED') {
      items.push(tx);
      totalAmount += Math.abs(Number(tx.amount) || 0);
    }
  }

  return {
    count: items.length,
    totalAmount,
    items,
  };
}

/**
 * Classifies an existing business expense transaction into the 6 read-only legacy matching buckets (Section 8):
 * 1. KEEP_EXISTING_ID ('유지'): expensePayerType / expensePayerId already registered
 * 2. EXACT_NAME_MATCH ('매칭 후보'): bankAccount exactly equals 1 employee displayName
 * 3. TRIMMED_SPACE_EXACT_MATCH ('매칭 후보'): space-stripped bankAccount exactly equals 1 employee displayName
 * 4. PARTIAL_MATCH ('확인 필요'): partial name match (or account-number-only match)
 * 5. MULTIPLE_MATCH ('확인 필요'): 2+ employees matched (homonyms or substring collision)
 * 6. NO_MATCH ('확인 필요'): no employee matched
 */
export function classifyLegacyExpensePayerMatch(
  tx: ExpensePayerTransactionLike,
  users: ExpensePayerUser[]
): LegacyExpensePayerMatchResult {
  const txId = String(tx.id || '');
  const date = String(tx.date || tx.depositDate || '').slice(0, 10);
  const month = date.length >= 7 ? date.slice(0, 7) : '미지정';
  const category = String(tx.category || '');
  const amount = Math.abs(Number(tx.amount) || 0);
  const bankAccount = String(tx.bankAccount || '').trim();
  const memo = String(tx.memo || '').trim();

  if (tx.expensePayerType === 'COMPANY' || tx.expensePayerType === 'EXCLUDED' || (tx.expensePayerType === 'EMPLOYEE' && tx.expensePayerId)) {
    const matched = tx.expensePayerId ? users.find((u) => u.uid === tx.expensePayerId) : undefined;
    return {
      txId,
      date,
      month,
      category,
      amount,
      bankAccount,
      memo,
      matchCategory: 'KEEP_EXISTING_ID',
      disposition: '유지',
      candidateUsers: matched
        ? [{ uid: matched.uid, displayName: getUserDisplayName(matched) || tx.expensePayerName || '' }]
        : tx.expensePayerId
        ? [{ uid: tx.expensePayerId, displayName: tx.expensePayerName || '' }]
        : [],
      existingPayerType: tx.expensePayerType,
      existingPayerId: tx.expensePayerId || undefined,
      existingPayerName: tx.expensePayerName || undefined,
      reason:
        tx.expensePayerType === 'COMPANY'
          ? '사무소 공용자금으로 확정 등록됨'
          : tx.expensePayerType === 'EXCLUDED'
          ? '개인환급 제외로 확정 등록됨'
          : '비용 부담자 고유 UID 등록 완료',
    };
  }

  const m = matchLegacyBankAccountUsers(bankAccount, users);

  // 1. Exact trimmed name match
  if (m.exactNameMatches.length === 1) {
    const u = m.exactNameMatches[0];
    return {
      txId,
      date,
      month,
      category,
      amount,
      bankAccount,
      memo,
      matchCategory: 'EXACT_NAME_MATCH',
      disposition: '매칭 후보',
      candidateUsers: [{ uid: u.uid, displayName: getUserDisplayName(u) }],
      reason: `계좌/카드정보('${bankAccount}')가 사원 성명('${getUserDisplayName(u)}')과 정확히 일치`,
    };
  }
  if (m.exactNameMatches.length > 1) {
    return {
      txId,
      date,
      month,
      category,
      amount,
      bankAccount,
      memo,
      matchCategory: 'MULTIPLE_MATCH',
      disposition: '확인 필요',
      candidateUsers: m.exactNameMatches.map((u) => ({ uid: u.uid, displayName: getUserDisplayName(u) })),
      reason: `동명이인 ${m.exactNameMatches.length}명이 정확히 일치하여 수동 구분 필요`,
    };
  }

  // 2. Space-removed exact name match
  if (m.trimmedSpaceExactMatches.length === 1) {
    const u = m.trimmedSpaceExactMatches[0];
    return {
      txId,
      date,
      month,
      category,
      amount,
      bankAccount,
      memo,
      matchCategory: 'TRIMMED_SPACE_EXACT_MATCH',
      disposition: '매칭 후보',
      candidateUsers: [{ uid: u.uid, displayName: getUserDisplayName(u) }],
      reason: `공백 제거 후 성명('${getUserDisplayName(u)}')과 정확히 일치`,
    };
  }
  if (m.trimmedSpaceExactMatches.length > 1) {
    return {
      txId,
      date,
      month,
      category,
      amount,
      bankAccount,
      memo,
      matchCategory: 'MULTIPLE_MATCH',
      disposition: '확인 필요',
      candidateUsers: m.trimmedSpaceExactMatches.map((u) => ({ uid: u.uid, displayName: getUserDisplayName(u) })),
      reason: `공백 제거 후 복수 사원(${m.trimmedSpaceExactMatches.length}명) 일치`,
    };
  }

  // 3. Account number or partial matches
  const combinedPartialMap = new Map<string, ExpensePayerUser>();
  for (const u of [...m.accountNumberMatches, ...m.partialMatches]) {
    combinedPartialMap.set(u.uid, u);
  }
  const combinedPartial = Array.from(combinedPartialMap.values());

  if (combinedPartial.length > 1) {
    return {
      txId,
      date,
      month,
      category,
      amount,
      bankAccount,
      memo,
      matchCategory: 'MULTIPLE_MATCH',
      disposition: '확인 필요',
      candidateUsers: combinedPartial.map((u) => ({ uid: u.uid, displayName: getUserDisplayName(u) })),
      reason: `복수 사원(${combinedPartial.map((u) => getUserDisplayName(u)).join(', ')}) 부분 일치`,
    };
  }

  if (combinedPartial.length === 1) {
    const u = combinedPartial[0];
    return {
      txId,
      date,
      month,
      category,
      amount,
      bankAccount,
      memo,
      matchCategory: 'PARTIAL_MATCH',
      disposition: '확인 필요',
      candidateUsers: [{ uid: u.uid, displayName: getUserDisplayName(u) }],
      reason: `계좌/카드정보('${bankAccount}')가 '${getUserDisplayName(u)}'와 부분/계좌 일치 (자동 전환 금지, 수동 확인 필요)`,
    };
  }

  return {
    txId,
    date,
    month,
    category,
    amount,
    bankAccount,
    memo,
    matchCategory: 'NO_MATCH',
    disposition: '확인 필요',
    candidateUsers: [],
    reason: bankAccount
      ? `계좌/카드정보('${bankAccount}')와 일치하는 사원 없음 (공용자금/제외/사원 여부 확인 필요)`
      : '계좌/카드정보 및 비용 부담자 미입력 (수동 확인 필요)',
  };
}

/**
 * Legacy matching simulator matching the exact historical `financeExportService.isExpenseMatchedToUser`
 * logic (used ONLY inside the read-only comparison audit to report exact diffs vs new UID-based calculation).
 */
function matchesLegacyBankAccountForAudit(tx: ExpensePayerTransactionLike, user: ExpensePayerUser): boolean {
  const bankAcc = (tx.bankAccount || '').trim();
  if (!bankAcc) return false;
  const normalizedBank = bankAcc.replace(/\s+/g, '').toLowerCase();
  const userName = getUserDisplayName(user);
  const normalizedUser = userName.replace(/\s+/g, '').toLowerCase();
  if (normalizedUser && normalizedUser.length >= 2) {
    if (normalizedBank.includes(normalizedUser) || normalizedUser.includes(normalizedBank)) {
      return true;
    }
  }
  const cleanAcc = (user.accountNumber || '').replace(/[^0-9]/g, '');
  const cleanBankAcc = bankAcc.replace(/[^0-9]/g, '');
  if (cleanAcc && cleanAcc.length >= 6 && cleanBankAcc && cleanBankAcc.includes(cleanAcc)) {
    return true;
  }
  return false;
}

/**
 * Read-Only Legacy vs Standard Expense Payer Audit & Per-Employee / Per-Month Diff Report (Sections 8 & 9).
 * ZERO writes/mutations.
 */
export function buildLegacyVsStandardPayerAuditReport(
  transactions: ExpensePayerTransactionLike[],
  users: ExpensePayerUser[],
  options: { startDate?: string; endDate?: string } = {}
): LegacyVsStandardPayerAuditReport {
  const { startDate = '', endDate = '' } = options;

  const businessExpenses = transactions.filter((tx) => {
    if (isExpenseIneligibleStatus(tx)) return false;
    const typeLower = String(tx.type || '').trim().toLowerCase();
    if (typeLower !== 'expense') return false;
    if (isNonReimbursableExpenseCategory(tx)) return false;
    const d = String(tx.date || tx.depositDate || '').slice(0, 10);
    if (startDate && d && d < startDate) return false;
    if (endDate && d && d > endDate) return false;
    return true;
  });

  const categoryCounts: Record<LegacyPayerMatchCategory, number> = {
    KEEP_EXISTING_ID: 0,
    EXACT_NAME_MATCH: 0,
    TRIMMED_SPACE_EXACT_MATCH: 0,
    PARTIAL_MATCH: 0,
    MULTIPLE_MATCH: 0,
    NO_MATCH: 0,
  };
  const dispositionCounts: Record<LegacyPayerMatchDisposition, number> = {
    유지: 0,
    '매칭 후보': 0,
    '확인 필요': 0,
  };

  const items: LegacyExpensePayerMatchResult[] = [];
  let unidentifiedCount = 0;
  let unidentifiedAmount = 0;

  const empLegacyMap = new Map<string, { amount: number; count: number }>();
  const empStandardMap = new Map<string, { amount: number; count: number }>();
  const monthMap = new Map<
    string,
    {
      legacyTotal: number;
      standardTotal: number;
      unidentifiedCount: number;
      unidentifiedAmount: number;
    }
  >();

  // Include retired/historical employee UIDs referenced by saved transactions (excluding test accounts)
  const testUserUids = new Set<string>(users.filter((u) => u && u.isTestAccount).map((u) => u.uid));
  const nonTestUsers = users.filter((u) => u && !u.isTestAccount);
  const allUsersMap = new Map<string, ExpensePayerUser>();
  for (const u of nonTestUsers) {
    if (u.uid) allUsersMap.set(u.uid, u);
  }

  for (const tx of businessExpenses) {
    const amt = Math.abs(Number(tx.amount) || 0);
    const matchRes = classifyLegacyExpensePayerMatch(tx, nonTestUsers);
    items.push(matchRes);
    categoryCounts[matchRes.matchCategory]++;
    dispositionCounts[matchRes.disposition]++;

    const monthEntry = monthMap.get(matchRes.month) || {
      legacyTotal: 0,
      standardTotal: 0,
      unidentifiedCount: 0,
      unidentifiedAmount: 0,
    };

    // Legacy calculation (reproduces old bankAccount string matching per active user)
    for (const u of nonTestUsers) {
      if (isUserDisabled(u)) continue;
      if (matchesLegacyBankAccountForAudit(tx, u)) {
        const prev = empLegacyMap.get(u.uid) || { amount: 0, count: 0 };
        empLegacyMap.set(u.uid, { amount: prev.amount + amt, count: prev.count + 1 });
        monthEntry.legacyTotal += amt;
      }
    }

    // New Standard UID-only calculation
    const stdAttr = resolveExpensePayerAttribution(tx, nonTestUsers, 'STANDARD_UID_ONLY');
    if (stdAttr.reimbursable && stdAttr.employeeUid) {
      if (testUserUids.has(stdAttr.employeeUid)) {
        monthMap.set(matchRes.month, monthEntry);
        continue;
      }
      if (!allUsersMap.has(stdAttr.employeeUid)) {
        allUsersMap.set(stdAttr.employeeUid, {
          uid: stdAttr.employeeUid,
          displayName: stdAttr.employeeName || '이전 사원',
          disabled: true,
          distributionRate: 0,
        });
      }
      const prev = empStandardMap.get(stdAttr.employeeUid) || { amount: 0, count: 0 };
      empStandardMap.set(stdAttr.employeeUid, { amount: prev.amount + amt, count: prev.count + 1 });
      monthEntry.standardTotal += amt;
    } else if (stdAttr.status === 'UNIDENTIFIED') {
      unidentifiedCount++;
      unidentifiedAmount += amt;
      monthEntry.unidentifiedCount++;
      monthEntry.unidentifiedAmount += amt;
    }

    monthMap.set(matchRes.month, monthEntry);
  }

  const employeeDiffs: EmployeeSettlementDiffRow[] = Array.from(allUsersMap.values())
    .map((u) => {
      const leg = empLegacyMap.get(u.uid) || { amount: 0, count: 0 };
      const std = empStandardMap.get(u.uid) || { amount: 0, count: 0 };
      return {
        uid: u.uid,
        displayName: getUserDisplayName(u) || '미등록',
        disabled: isUserDisabled(u),
        distributionRate:
          typeof u.distributionRate === 'number' && Number.isFinite(u.distributionRate)
            ? u.distributionRate
            : 0,
        legacyPersonalExpense: leg.amount,
        standardPersonalExpense: std.amount,
        diffPersonalExpense: std.amount - leg.amount,
        legacyExpenseCount: leg.count,
        standardExpenseCount: std.count,
      };
    })
    .filter((r) => r.legacyPersonalExpense > 0 || r.standardPersonalExpense > 0 || r.distributionRate > 0)
    .sort((a, b) => Math.abs(b.diffPersonalExpense) - Math.abs(a.diffPersonalExpense) || a.displayName.localeCompare(b.displayName, 'ko-KR'));

  const monthlyDiffs: MonthlySettlementDiffRow[] = Array.from(monthMap.entries())
    .map(([month, v]) => ({
      month,
      legacyTotalPersonalExpense: v.legacyTotal,
      standardTotalPersonalExpense: v.standardTotal,
      diffPersonalExpense: v.standardTotal - v.legacyTotal,
      unidentifiedCount: v.unidentifiedCount,
      unidentifiedAmount: v.unidentifiedAmount,
    }))
    .sort((a, b) => b.month.localeCompare(a.month));

  return {
    totalBusinessExpenses: businessExpenses.length,
    totalBusinessExpenseAmount: businessExpenses.reduce((s, t) => s + Math.abs(Number(t.amount) || 0), 0),
    unidentifiedCount,
    unidentifiedAmount,
    categoryCounts,
    dispositionCounts,
    items,
    employeeDiffs,
    monthlyDiffs,
  };
}
