import { FinancialTransaction } from '../types/finance';
import { UserProfile } from '../types';
import { calculateCanonicalFinanceSummary } from './financeAccountingService';
import {
  LegacyVsStandardPayerAuditReport,
  buildLegacyVsStandardPayerAuditReport,
  isNonReimbursableExpenseCategory,
} from './expensePayerService';

function isLegacyRefundOrAdjustment(tx: Record<string, any>): boolean {
  return Boolean(
    tx.type === 'refund' ||
      tx.incomeType === '환불/매출조정' ||
      tx.expenseType === '환불/매출조정' ||
      String(tx.category || '').includes('환불') ||
      String(tx.category || '').includes('매출조정') ||
      String(tx.memo || '').includes('환불') ||
      String(tx.memo || '').includes('매출조정')
  );
}

function normalizeLegacyIncomeCategory(name: unknown): string {
  const s = String(name || '').trim();
  if (s.includes('착수금') || s.includes('계약금')) return '계약금';
  if (s.includes('잔금')) return '잔금';
  if (s === '업무 수임료 (완납)' || s === '구직자 수임료 (완납)') return '수임료 (완납)';
  if (s === '업무 수임료 (미수금)' || s === '구직자 수임료 (미수금)') return '수임료 (미수금)';
  if (s === '업무 수임료 (미수금 입금)' || s === '구직자 수임료 (미수금 입금)') return '수임료 (미수금 입금)';
  if (s === '업무 수임료 (분할입금)' || s === '구직자 수임료 (분할입금)') return '수임료 (분할입금)';
  return s;
}

export type AuditActionBucket = 'KEEP' | 'ADD' | 'UPDATE' | 'CANCEL' | 'NEEDS_REVIEW';
export type AuditSeverity = 'critical' | 'warning' | 'info';

export type AuditIssueType =
  | 'DUPLICATE_SUSPECT'
  | 'MISSING_LEDGER_SYNC'
  | 'AMOUNT_MISMATCH'
  | 'DATE_MISMATCH'
  | 'TYPE_OR_MEMO_MISMATCH'
  | 'RECEIVABLE_STATUS_MISMATCH'
  | 'RECEIVABLE_DUPLICATE_COLLECTION'
  | 'DELETED_OR_CANCELLED_RESURRECTION'
  | 'PENDING_OR_FUTURE_IN_CONFIRMED'
  | 'VIRTUAL_WITHOUT_DEPOSIT_DATE'
  | 'SOURCE_LINK_ERROR'
  | 'PERSONAL_EXPENSE_UNIDENTIFIED'
  | 'PERSONAL_EXPENSE_AMBIGUOUS'
  | 'DISTRIBUTION_RATE_ERROR'
  | 'DASHBOARD_FINANCE_DIVERGENCE'
  | 'INVALID_DATE_OR_AMOUNT'
  | 'FEE_COMPONENT_OVERLAP';

export interface AuditFinding {
  id: string;
  issueType: AuditIssueType;
  severity: AuditSeverity;
  actionBucket: AuditActionBucket;
  collection: string;
  documentId: string;
  sourceType?: string;
  sourceId?: string;
  sourceFeeId?: string;
  customerName?: string;
  date?: string;
  currentValue: string;
  expectedValue: string;
  diffAmount: number;
  reason: string;
}

export interface StandardFinanceSummary {
  totalIncome: number;
  totalRefund: number;
  netSales: number;
  totalExpense: number;
  netProfit: number;
  profitMargin: number | null;
  counts: {
    income: number;
    refund: number;
    expense: number;
    excludedPending: number;
    excludedFuture: number;
    excludedCancelledOrDeleted: number;
    excludedInvalid: number;
  };
}

export interface LegacyScreenSummary {
  totalIncome: number;
  totalExpense: number;
  totalRefundIncludedInExpense: number;
  netProfit: number;
  profitMargin: number | null;
  transactionCount: number;
  virtualTransactionCount: number;
}

export interface StandardEmployeeSettlementRow {
  uid: string;
  displayName: string;
  role: string;
  disabled: boolean;
  distributionRate: number;
  distributionAmount: number;
  personalExpense: number;
  totalSettlement: number;
  matchedExpenseCount: number;
}

export interface StandardEmployeeSettlementResult {
  rows: StandardEmployeeSettlementRow[];
  totalDistributionRate: number;
  rateSumValid: boolean;
  negativeNetProfitWarning: boolean;
  ambiguousExpenseIds: string[];
  unidentifiedExpenseIds: string[];
}

export type AuditTransactionRecord = Omit<
  Partial<FinancialTransaction>,
  'type' | 'sourceType' | 'status'
> & {
  id: string;
  type?: string;
  sourceType?: string;
  status?: string;
  [key: string]: any;
};

function normalizeSourceType(val: unknown): 'task' | 'job_seeker' | '' {
  const s = String(val || '').trim().toLowerCase();
  if (s === 'task') return 'task';
  if (s === 'job_seeker' || s === 'jobseeker' || s === 'foreign_job_seeker') return 'job_seeker';
  return '';
}

export interface FinanceAuditInput {
  transactions: AuditTransactionRecord[];
  receivables: Array<{ id: string; [key: string]: any }>;
  tasks: Array<{ id: string; [key: string]: any }>;
  jobSeekers: Array<{ id: string; [key: string]: any }>;
  users: Array<Partial<UserProfile> & { uid?: string; id?: string; [key: string]: any }>;
  startDate: string;
  endDate: string;
  todayKst?: string;
}

export interface FinanceAuditReport {
  generatedAt: string;
  period: { startDate: string; endDate: string; todayKst: string };
  readOnly: true;
  inputCounts: {
    transactions: number;
    receivables: number;
    tasks: number;
    jobSeekers: number;
    users: number;
  };
  standardSummary: StandardFinanceSummary;
  legacyFinanceSummary: LegacyScreenSummary;
  legacyDashboardSummary: LegacyScreenSummary;
  deltas: {
    financeVsStandardIncome: number;
    financeVsStandardExpense: number;
    financeVsStandardNetProfit: number;
    dashboardVsFinanceIncome: number;
    dashboardVsFinanceExpense: number;
    dashboardVsFinanceNetProfit: number;
  };
  employeeSettlement: StandardEmployeeSettlementResult;
  payerAudit: LegacyVsStandardPayerAuditReport;
  findings: AuditFinding[];
  bucketCounts: Record<AuditActionBucket, number>;
  issueTypeCounts: Partial<Record<AuditIssueType, number>>;
  severityCounts: Record<AuditSeverity, number>;
}

const LEGACY_MEMO_KEYWORDS = ['환불', '매출조정', '지출', '정산', '글로벌링크'];
const COMPANY_ACCOUNT_KEYWORDS = ['법인', '회사', '나무', 'namu', '사업자', '공동'];

/**
 * Returns YYYY-MM-DD in Asia/Seoul (KST, UTC+9) without depending on browser/server UTC midnight.
 */
export function getKstDateString(now: Date = new Date()): string {
  const kstMs = now.getTime() + 9 * 60 * 60 * 1000;
  const d = new Date(kstMs);
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getKstMonthString(now: Date = new Date()): string {
  return getKstDateString(now).slice(0, 7);
}

/**
 * Strictly checks YYYY-MM-DD format and calendar existence (handles leap years, rejects 2026-02-30 etc.).
 */
export function isValidCalendarDate(val: unknown): boolean {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1900 || year > 2100) return false;
  if (month < 1 || month > 12) return false;
  const maxDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return day >= 1 && day <= maxDay;
}

/**
 * Extracts a YYYY-MM-DD string from a date-like string (YYYY-MM-DD or ISO timestamp) if structurally present.
 */
export function extractDateCandidate(val: unknown): string {
  if (typeof val !== 'string') return '';
  const trimmed = val.trim();
  if (!trimmed) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
    return trimmed.slice(0, 10);
  }
  return trimmed;
}

export function isFutureDate(dateStr: string, todayKst: string = getKstDateString()): boolean {
  if (!isValidCalendarDate(dateStr) || !isValidCalendarDate(todayKst)) return false;
  return dateStr > todayKst;
}

export function parseStrictPositiveAmount(val: unknown): {
  valid: boolean;
  value: number;
  reason?: string;
} {
  if (val === null || val === undefined || val === '') {
    return { valid: false, value: NaN, reason: '금액 값이 비어 있습니다.' };
  }
  const num = typeof val === 'number' ? val : Number(String(val).replace(/,/g, '').trim());
  if (!Number.isFinite(num)) {
    return { valid: false, value: NaN, reason: `유효하지 않은 숫자 값(${String(val)})입니다.` };
  }
  if (num < 0) {
    return { valid: false, value: num, reason: `음수 금액(${num.toLocaleString('ko-KR')}원)이 저장되어 있습니다.` };
  }
  if (num === 0) {
    return { valid: false, value: 0, reason: '0원 거래입니다.' };
  }
  return { valid: true, value: num };
}

export type StandardTxCategoryType = 'income' | 'refund' | 'expense' | 'invalid';

/**
 * Standard transaction classification:
 * - Explicit `type` takes precedence (`income`, `refund`, `expense`).
 * - Does NOT flip explicit `type === 'income'` based on memo substring heuristics.
 * - Flags suspicious memo/category mismatches separately for human review.
 */
export function classifyStandardTransaction(tx: Record<string, any>): {
  kind: StandardTxCategoryType;
  legacyHeuristicWouldFlip: boolean;
  matchedLegacyKeyword?: string;
} {
  const rawType = String(tx.type || '').trim().toLowerCase();
  const category = String(tx.category || '').trim();
  const memo = String(tx.memo || '').trim();
  const combinedText = `${category} ${memo}`.toLowerCase();
  const matchedKeyword = LEGACY_MEMO_KEYWORDS.find((kw) => combinedText.includes(kw));

  if (rawType === 'refund') {
    return { kind: 'refund', legacyHeuristicWouldFlip: false };
  }

  if (rawType === 'income') {
    return {
      kind: 'income',
      legacyHeuristicWouldFlip: Boolean(matchedKeyword),
      matchedLegacyKeyword: matchedKeyword,
    };
  }

  if (rawType === 'expense') {
    const isExplicitRefundCategory =
      category === '환불' ||
      category === '수임료 환불' ||
      category === '매출조정(환불)' ||
      tx.isRefund === true ||
      tx.transactionSubType === 'refund';

    return {
      kind: isExplicitRefundCategory ? 'refund' : 'expense',
      legacyHeuristicWouldFlip: false,
    };
  }

  return { kind: 'invalid', legacyHeuristicWouldFlip: false };
}

export function isTransactionCancelledOrDeleted(tx: Record<string, any>): boolean {
  if (!tx) return true;
  if (tx.isDeleted === true || tx.isActive === false) return true;
  const status = String(tx.status || '').trim().toLowerCase();
  if (status === 'cancelled' || status === 'canceled' || status === 'deleted') return true;
  return false;
}

export function isTransactionPending(tx: Record<string, any>): boolean {
  const status = String(tx.status || '').trim().toLowerCase();
  return status === 'pending';
}

/**
 * Evaluates standard financial summary directly from confirmed `financial_transactions`
 * without virtual transaction fallback.
 */
export function evaluateStandardFinanceSummary(
  transactions: Array<Record<string, any>>,
  options: { startDate?: string; endDate?: string; todayKst?: string } = {}
): StandardFinanceSummary {
  const todayKst = options.todayKst || getKstDateString();
  const startDate = options.startDate || '';
  const endDate = options.endDate || '';

  let totalIncome = 0;
  let totalRefund = 0;
  let totalExpense = 0;

  const counts = {
    income: 0,
    refund: 0,
    expense: 0,
    excludedPending: 0,
    excludedFuture: 0,
    excludedCancelledOrDeleted: 0,
    excludedInvalid: 0,
  };

  for (const tx of transactions) {
    if (isTransactionCancelledOrDeleted(tx)) {
      counts.excludedCancelledOrDeleted++;
      continue;
    }

    const dateStr = extractDateCandidate(tx.date || tx.depositDate);
    if (!isValidCalendarDate(dateStr)) {
      counts.excludedInvalid++;
      continue;
    }

    if (startDate && dateStr < startDate) continue;
    if (endDate && dateStr > endDate) continue;

    if (isTransactionPending(tx)) {
      counts.excludedPending++;
      continue;
    }

    if (isFutureDate(dateStr, todayKst)) {
      counts.excludedFuture++;
      continue;
    }

    const amountCheck = parseStrictPositiveAmount(tx.amount);
    if (!amountCheck.valid) {
      counts.excludedInvalid++;
      continue;
    }

    const cls = classifyStandardTransaction(tx);
    if (cls.kind === 'invalid') {
      counts.excludedInvalid++;
      continue;
    }

    if (cls.kind === 'income') {
      totalIncome += amountCheck.value;
      counts.income++;
    } else if (cls.kind === 'refund') {
      totalRefund += amountCheck.value;
      counts.refund++;
    } else if (cls.kind === 'expense') {
      totalExpense += amountCheck.value;
      counts.expense++;
    }
  }

  const netSales = totalIncome - totalRefund;
  const netProfit = netSales - totalExpense;
  const profitMargin =
    netSales > 0 ? Number(((netProfit / netSales) * 100).toFixed(1)) : null;

  return {
    totalIncome,
    totalRefund,
    netSales,
    totalExpense,
    netProfit,
    profitMargin,
    counts,
  };
}

/**
 * Standard employee profit distribution & personal expense settlement evaluator.
 * - Uses explicit employeeId/payerUid first, then legacy bankAccount matching.
 * - Excludes refunds, pending, cancelled, deleted, future, and invalid expenses.
 * - Detects homonyms / multi-employee collisions and NEVER double-reimburses.
 */
export function evaluateStandardEmployeeSettlement(
  transactions: AuditTransactionRecord[],
  users: Array<Partial<UserProfile> & { uid?: string; id?: string; [key: string]: any }>,
  netProfit: number,
  options: { startDate?: string; endDate?: string; todayKst?: string } = {}
): StandardEmployeeSettlementResult {
  const todayKst = options.todayKst || getKstDateString();
  const startDate = options.startDate || '';
  const endDate = options.endDate || '';

  const normalizedUsers = users.map((u) => ({
    uid: String(u.uid || u.id || ''),
    displayName: String(u.displayName || '').trim(),
    role: String(u.role || 'employee'),
    disabled: Boolean(u.disabled),
    distributionRate:
      typeof u.distributionRate === 'number' && Number.isFinite(u.distributionRate)
        ? u.distributionRate
        : 0,
    accountDigits: String(u.accountNumber || '').replace(/[^0-9]/g, ''),
  }));

  const userByUid = new Map(normalizedUsers.map((u) => [u.uid, u]));
  const personalExpenseByUid = new Map<string, { amount: number; count: number }>();
  const ambiguousExpenseIds: string[] = [];
  const unidentifiedExpenseIds: string[] = [];

  for (const tx of transactions) {
    if (isTransactionCancelledOrDeleted(tx) || isTransactionPending(tx)) continue;

    const dateStr = extractDateCandidate(tx.date || tx.depositDate);
    if (!isValidCalendarDate(dateStr) || isFutureDate(dateStr, todayKst)) continue;
    if (startDate && dateStr < startDate) continue;
    if (endDate && dateStr > endDate) continue;

    const amountCheck = parseStrictPositiveAmount(tx.amount);
    if (!amountCheck.valid) continue;

    const cls = classifyStandardTransaction(tx);
    // Refunds and non-business payouts are strictly excluded from employee personal expense reimbursement
    if (cls.kind !== 'expense' || isNonReimbursableExpenseCategory(tx)) continue;

    // Structured expensePayerType takes absolute precedence
    if (tx.expensePayerType === 'COMPANY' || tx.expensePayerType === 'EXCLUDED') {
      continue;
    }

    const explicitEmployeeId = String(
      (tx.expensePayerType === 'EMPLOYEE' ? tx.expensePayerId : '') ||
        tx.employeeId ||
        tx.payerUid ||
        tx.reimbursedEmployeeId ||
        ''
    ).trim();

    if (explicitEmployeeId) {
      if (userByUid.has(explicitEmployeeId) || tx.expensePayerType === 'EMPLOYEE') {
        const cur = personalExpenseByUid.get(explicitEmployeeId) || { amount: 0, count: 0 };
        personalExpenseByUid.set(explicitEmployeeId, {
          amount: cur.amount + amountCheck.value,
          count: cur.count + 1,
        });
      } else {
        unidentifiedExpenseIds.push(tx.id);
      }
      continue;
    }

    const bankAcc = String(tx.bankAccount || '').trim();
    if (!bankAcc) continue;

    const bankLower = bankAcc.toLowerCase();
    const isCompanyAccount = COMPANY_ACCOUNT_KEYWORDS.some((kw) => bankLower.includes(kw));
    if (isCompanyAccount) continue;

    const bankDigits = bankAcc.replace(/[^0-9]/g, '');
    const matchedUids = new Set<string>();

    // Priority 2a: Exact account number match (6+ digits)
    if (bankDigits.length >= 6) {
      for (const u of normalizedUsers) {
        if (u.accountDigits.length >= 6 && (bankDigits.includes(u.accountDigits) || u.accountDigits.includes(bankDigits))) {
          matchedUids.add(u.uid);
        }
      }
    }

    // Priority 2b: Name match when account number did not uniquely match
    if (matchedUids.size === 0) {
      const normalizedBank = bankAcc.replace(/\s+/g, '');
      for (const u of normalizedUsers) {
        if (!u.displayName) continue;
        const cleanName = u.displayName.replace(/\s+/g, '');
        if (cleanName.length < 2) continue;
        // Token-aware or exact match first, then substring match to detect collisions
        if (normalizedBank === cleanName || normalizedBank.includes(cleanName)) {
          matchedUids.add(u.uid);
        }
      }
    }

    if (matchedUids.size === 1) {
      const uid = Array.from(matchedUids)[0];
      const cur = personalExpenseByUid.get(uid) || { amount: 0, count: 0 };
      personalExpenseByUid.set(uid, {
        amount: cur.amount + amountCheck.value,
        count: cur.count + 1,
      });
    } else if (matchedUids.size > 1) {
      // Ambiguous / homonym collision -> NEVER double-reimburse
      ambiguousExpenseIds.push(tx.id);
    } else {
      // Non-empty non-company bankAccount that didn't match any staff member
      unidentifiedExpenseIds.push(tx.id);
    }
  }

  const activeUsersWithRate = normalizedUsers.filter((u) => !u.disabled && u.distributionRate > 0);
  const totalDistributionRate = Number(
    activeUsersWithRate.reduce((sum, u) => sum + u.distributionRate, 0).toFixed(4)
  );
  const rateSumValid =
    activeUsersWithRate.length === 0 || Math.abs(totalDistributionRate - 100) < 0.001;

  const rows: StandardEmployeeSettlementRow[] = normalizedUsers
    .filter((u) => {
      const exp = personalExpenseByUid.get(u.uid);
      return u.distributionRate > 0 || (exp && exp.amount > 0);
    })
    .map((u) => {
      const exp = personalExpenseByUid.get(u.uid) || { amount: 0, count: 0 };
      const distributionAmount = Math.floor(netProfit * (u.distributionRate / 100));
      return {
        uid: u.uid,
        displayName: u.displayName || '미지정',
        role: u.role,
        disabled: u.disabled,
        distributionRate: u.distributionRate,
        distributionAmount,
        personalExpense: exp.amount,
        totalSettlement: distributionAmount + exp.amount,
        matchedExpenseCount: exp.count,
      };
    });

  return {
    rows,
    totalDistributionRate,
    rateSumValid,
    negativeNetProfitWarning: netProfit < 0,
    ambiguousExpenseIds,
    unidentifiedExpenseIds,
  };
}

/**
 * Reproduces current legacy FinanceManagement.tsx combined calculation (for read-only diff comparison).
 */
export function evaluateLegacyFinanceSummary(input: {
  transactions: AuditTransactionRecord[];
  tasks: Array<{ id: string; [key: string]: any }>;
  jobSeekers: Array<{ id: string; [key: string]: any }>;
  startDate: string;
  endDate: string;
}): LegacyScreenSummary {
  const { transactions, tasks, jobSeekers, startDate, endDate } = input;

  // Legacy FinanceManagement onSnapshot filters `!item.isDeleted` and queries `[startDate, endDate]`
  const inRangeNotDeleted = transactions.filter((tx) => {
    if (tx.isDeleted) return false;
    const d = String(tx.date || '');
    return (!startDate || d >= startDate) && (!endDate || d <= endDate);
  });

  const existingSourceFeeIds = new Set<string>();
  const existingFeeSignatures = new Set<string>();

  for (const tx of inRangeNotDeleted) {
    if (tx.sourceFeeId) existingSourceFeeIds.add(String(tx.sourceFeeId));
    const dateStr = String(tx.date || '');
    const custName = String(tx.customerName || '').trim().toLowerCase();
    const amt = Math.abs(Number(tx.amount || 0));
    const cat = String(tx.category || '').trim().toLowerCase();
    existingFeeSignatures.add(`${custName}_${dateStr}_${amt}_${cat}`);
  }

  const virtualTransactions: any[] = [];

  for (const t of tasks) {
    if (t.isDeleted || !Array.isArray(t.itemizedFees)) continue;
    t.itemizedFees.forEach((it: any, idx: number) => {
      const feeId = it.id || `itemized_${idx}`;
      const amt = Number(it.amount) || 0;
      if (amt <= 0) return;

      const labelStr = (it.label || '').toLowerCase();
      const isExpenseItem =
        it.type === 'expense' ||
        it.category === 'expense' ||
        it.type === '환불' ||
        it.type === '매출조정' ||
        labelStr.includes('지출') ||
        labelStr.includes('정산') ||
        labelStr.includes('환불') ||
        labelStr.includes('매출조정') ||
        labelStr.includes('글로벌링크');

      const dateStr = it.date || it.depositDate || it.dueDate || t.contractDate || t.receptionDate || '';
      if (!dateStr) return;
      if ((startDate && dateStr < startDate) || (endDate && dateStr > endDate)) return;

      const custName = String(t.customerName || t.customerNameKor || '').trim();
      const normalizedCat = isExpenseItem ? it.label || '업무지출' : normalizeLegacyIncomeCategory(it.label);
      const signature = `${custName.toLowerCase()}_${dateStr}_${amt}_${normalizedCat.toLowerCase()}`;

      if (existingSourceFeeIds.has(feeId) || existingFeeSignatures.has(signature)) return;

      virtualTransactions.push({
        id: `virtual_task_${t.id}_${feeId}`,
        type: isExpenseItem ? 'expense' : 'income',
        date: dateStr,
        amount: amt,
        category: normalizedCat,
        customerName: custName,
        memo: `[업무항목] ${it.label || ''}`,
        status: 'completed',
      });
      existingSourceFeeIds.add(feeId);
      existingFeeSignatures.add(signature);
    });
  }

  for (const s of jobSeekers) {
    if (s.isDeleted || !Array.isArray(s.itemizedFees)) continue;
    s.itemizedFees.forEach((it: any, idx: number) => {
      const feeId = it.id || `itemized_${idx}`;
      const amt = Number(it.amount) || 0;
      if (amt <= 0) return;

      const labelStr = (it.label || '').toLowerCase();
      const isExpenseItem =
        it.type === 'expense' ||
        it.category === 'expense' ||
        it.type === '환불' ||
        it.type === '매출조정' ||
        labelStr.includes('지출') ||
        labelStr.includes('정산') ||
        labelStr.includes('환불') ||
        labelStr.includes('매출조정') ||
        labelStr.includes('글로벌링크');

      const dateStr = it.date || it.depositDate || it.dueDate || s.registrationDate || '';
      if (!dateStr) return;
      if ((startDate && dateStr < startDate) || (endDate && dateStr > endDate)) return;

      const custName = String(s.name || s.nameKor || '').trim();
      const normalizedCat = isExpenseItem ? it.label || '구직자지출' : normalizeLegacyIncomeCategory(it.label);
      const signature = `${custName.toLowerCase()}_${dateStr}_${amt}_${normalizedCat.toLowerCase()}`;

      if (existingSourceFeeIds.has(feeId) || existingFeeSignatures.has(signature)) return;

      virtualTransactions.push({
        id: `virtual_seeker_${s.id}_${feeId}`,
        type: isExpenseItem ? 'expense' : 'income',
        date: dateStr,
        amount: amt,
        category: normalizedCat,
        customerName: custName,
        memo: `[구직자항목] ${it.label || ''}`,
        status: 'completed',
      });
      existingSourceFeeIds.add(feeId);
      existingFeeSignatures.add(signature);
    });
  }

  const combined = [...inRangeNotDeleted, ...virtualTransactions];
  const canonical = calculateCanonicalFinanceSummary(combined as any, { startDate, endDate });

  let refundIncluded = 0;
  for (const tx of combined) {
    if (isTransactionCancelledOrDeleted(tx)) continue;
    if (isLegacyRefundOrAdjustment(tx as any)) {
      refundIncluded += Math.abs(Number(tx.amount || 0));
    }
  }

  return {
    totalIncome: canonical.totalIncome,
    totalExpense: canonical.totalExpense,
    totalRefundIncludedInExpense: refundIncluded,
    netProfit: canonical.netProfit,
    profitMargin:
      canonical.totalIncome > 0
        ? Number(((canonical.netProfit / canonical.totalIncome) * 100).toFixed(1))
        : null,
    transactionCount: combined.filter((t) => !isTransactionCancelledOrDeleted(t)).length,
    virtualTransactionCount: virtualTransactions.length,
  };
}

/**
 * Reproduces current legacy Dashboard.tsx combined calculation (for read-only diff comparison).
 * Highlights the exact divergence from FinanceManagement (e.g., cancelled/deleted resurrection, raw category signatures).
 */
export function evaluateLegacyDashboardSummary(input: {
  transactions: AuditTransactionRecord[];
  tasks: Array<{ id: string; [key: string]: any }>;
  jobSeekers: Array<{ id: string; [key: string]: any }>;
  startDate: string;
  endDate: string;
}): LegacyScreenSummary {
  const { transactions, tasks, jobSeekers, startDate, endDate } = input;

  // Legacy Dashboard filters out cancelled/deleted BEFORE building existingSourceFeeIds!
  const activeDbTransactions = transactions.filter((tx) => {
    const d = String(tx.date || '');
    if ((startDate && d < startDate) || (endDate && d > endDate)) return false;
    return !isTransactionCancelledOrDeleted(tx);
  });

  const existingSourceFeeIds = new Set<string>();
  const existingFeeSignatures = new Set<string>();

  for (const tx of activeDbTransactions) {
    if (tx.sourceFeeId) existingSourceFeeIds.add(String(tx.sourceFeeId));
    const dateStr = String(tx.date || '');
    const custName = String(tx.customerName || '').trim().toLowerCase();
    const amt = Math.abs(Number(tx.amount || 0));
    const cat = String(tx.category || '').trim().toLowerCase();
    existingFeeSignatures.add(`${custName}_${dateStr}_${amt}_${cat}`);
  }

  const virtualTransactions: any[] = [];

  for (const t of tasks) {
    if (t.isDeleted || !Array.isArray(t.itemizedFees)) continue;
    t.itemizedFees.forEach((it: any, idx: number) => {
      const feeId = it.id || `itemized_${idx}`;
      const amt = Number(it.amount) || 0;
      if (amt <= 0) return;

      const labelStr = (it.label || '').toLowerCase();
      const isExpenseItem =
        it.type === 'expense' ||
        it.category === 'expense' ||
        it.type === '환불' ||
        it.type === '매출조정' ||
        labelStr.includes('지출') ||
        labelStr.includes('정산') ||
        labelStr.includes('환불') ||
        labelStr.includes('매출조정') ||
        labelStr.includes('글로벌링크');

      const dateStr = it.date || it.depositDate || it.dueDate || t.contractDate || t.receptionDate || '';
      if (!dateStr) return;
      if ((startDate && dateStr < startDate) || (endDate && dateStr > endDate)) return;

      const custName = String(t.customerName || t.customerNameKor || '').trim();
      // Legacy Dashboard does NOT normalizeIncomeCategory here
      const categoryLabel = isExpenseItem ? it.label || '업무지출' : it.label || '수임료';
      const signature = `${custName.toLowerCase()}_${dateStr}_${amt}_${categoryLabel.toLowerCase()}`;

      if (existingSourceFeeIds.has(feeId) || existingFeeSignatures.has(signature)) return;

      virtualTransactions.push({
        id: `virtual_task_${t.id}_${feeId}`,
        type: isExpenseItem ? 'expense' : 'income',
        date: dateStr,
        amount: amt,
        category: categoryLabel,
        customerName: custName,
        memo: `[업무항목] ${it.label || ''}`,
        status: 'completed',
      });
      existingSourceFeeIds.add(feeId);
      existingFeeSignatures.add(signature);
    });
  }

  for (const s of jobSeekers) {
    if (s.isDeleted || !Array.isArray(s.itemizedFees)) continue;
    s.itemizedFees.forEach((it: any, idx: number) => {
      const feeId = it.id || `itemized_${idx}`;
      const amt = Number(it.amount) || 0;
      if (amt <= 0) return;

      const labelStr = (it.label || '').toLowerCase();
      const isExpenseItem =
        it.type === 'expense' ||
        it.category === 'expense' ||
        it.type === '환불' ||
        it.type === '매출조정' ||
        labelStr.includes('지출') ||
        labelStr.includes('정산') ||
        labelStr.includes('환불') ||
        labelStr.includes('매출조정') ||
        labelStr.includes('글로벌링크');

      const dateStr = it.date || it.depositDate || it.dueDate || s.registrationDate || '';
      if (!dateStr) return;
      if ((startDate && dateStr < startDate) || (endDate && dateStr > endDate)) return;

      const custName = String(s.name || s.nameKor || '').trim();
      const categoryLabel = isExpenseItem ? it.label || '구직자지출' : it.label || '수임료';
      const signature = `${custName.toLowerCase()}_${dateStr}_${amt}_${categoryLabel.toLowerCase()}`;

      if (existingSourceFeeIds.has(feeId) || existingFeeSignatures.has(signature)) return;

      virtualTransactions.push({
        id: `virtual_seeker_${s.id}_${feeId}`,
        type: isExpenseItem ? 'expense' : 'income',
        date: dateStr,
        amount: amt,
        category: categoryLabel,
        customerName: custName,
        memo: `[구직자항목] ${it.label || ''}`,
        status: 'completed',
      });
      existingSourceFeeIds.add(feeId);
      existingFeeSignatures.add(signature);
    });
  }

  const combined = [...activeDbTransactions, ...virtualTransactions];
  const canonical = calculateCanonicalFinanceSummary(combined as any, { startDate, endDate });

  let refundIncluded = 0;
  for (const tx of combined) {
    if (isLegacyRefundOrAdjustment(tx as any)) {
      refundIncluded += Math.abs(Number(tx.amount || 0));
    }
  }

  return {
    totalIncome: canonical.totalIncome,
    totalExpense: canonical.totalExpense,
    totalRefundIncludedInExpense: refundIncluded,
    netProfit: canonical.netProfit,
    profitMargin:
      canonical.totalIncome > 0
        ? Number(((canonical.netProfit / canonical.totalIncome) * 100).toFixed(1))
        : null,
    transactionCount: combined.length,
    virtualTransactionCount: virtualTransactions.length,
  };
}

interface ExtractedSourceFee {
  sourceType: 'task' | 'job_seeker';
  sourceId: string;
  sourceFeeId: string;
  feeKind: 'down_payment' | 'balance' | 'itemized';
  label: string;
  amount: number;
  actualDepositDate: string;
  fallbackDate: string;
  isPaidFlag: boolean;
  isReceivableType: boolean;
  isExpenseLike: boolean;
  customerName: string;
  managementNo: string;
  linkedOtherId?: string;
}

function extractSourceFees(
  tasks: Array<{ id: string; [key: string]: any }>,
  jobSeekers: Array<{ id: string; [key: string]: any }>
): ExtractedSourceFee[] {
  const result: ExtractedSourceFee[] = [];

  for (const t of tasks) {
    if (t.isDeleted) continue;
    const customerName = String(t.customerName || t.customerNameKor || '').trim();
    const managementNo = String(t.managementNo || '').trim();
    const linkedSeekerId = String(t.jobSeekerId || t.foreignJobSeekerId || '').trim() || undefined;
    const fallbackDate = extractDateCandidate(t.contractDate || t.receptionDate);

    if (Number(t.downPayment) > 0) {
      result.push({
        sourceType: 'task',
        sourceId: t.id,
        sourceFeeId: 'down_payment',
        feeKind: 'down_payment',
        label: '계약금',
        amount: Number(t.downPayment),
        actualDepositDate: extractDateCandidate(t.downPaymentDate),
        fallbackDate,
        isPaidFlag: Boolean(t.isDownPaymentPaid || t.downPaymentDate),
        isReceivableType: false,
        isExpenseLike: false,
        customerName,
        managementNo,
        linkedOtherId: linkedSeekerId,
      });
    }

    if (Number(t.balance) > 0) {
      result.push({
        sourceType: 'task',
        sourceId: t.id,
        sourceFeeId: 'balance',
        feeKind: 'balance',
        label: '잔금',
        amount: Number(t.balance),
        actualDepositDate: extractDateCandidate(t.balanceDate),
        fallbackDate,
        isPaidFlag: Boolean(t.isBalancePaid || t.balanceDate),
        isReceivableType: false,
        isExpenseLike: false,
        customerName,
        managementNo,
        linkedOtherId: linkedSeekerId,
      });
    }

    if (Array.isArray(t.itemizedFees)) {
      t.itemizedFees.forEach((it: any, idx: number) => {
        const amt = Number(it.amount) || 0;
        if (amt <= 0) return;
        const label = String(it.label || '항목').trim();
        const labelLower = label.toLowerCase();
        const isExpenseLike =
          it.type === 'expense' ||
          it.category === 'expense' ||
          it.type === '환불' ||
          it.type === '매출조정' ||
          labelLower.includes('지출') ||
          labelLower.includes('정산') ||
          labelLower.includes('환불') ||
          labelLower.includes('매출조정') ||
          labelLower.includes('글로벌링크');

        const isReceivableType =
          it.type === 'receivable' ||
          it.feeType === 'RECEIVABLE' ||
          labelLower.includes('미수');

        result.push({
          sourceType: 'task',
          sourceId: t.id,
          sourceFeeId: String(it.id || `itemized_${idx}`),
          feeKind: 'itemized',
          label,
          amount: amt,
          actualDepositDate: extractDateCandidate(it.date || it.depositDate),
          fallbackDate: extractDateCandidate(it.dueDate) || fallbackDate,
          isPaidFlag: it.isPaid === true,
          isReceivableType,
          isExpenseLike,
          customerName,
          managementNo,
          linkedOtherId: linkedSeekerId,
        });
      });
    }
  }

  for (const s of jobSeekers) {
    if (s.isDeleted) continue;
    const customerName = String(s.name || s.nameKor || '').trim();
    const managementNo = String(s.managementNo || '').trim();
    const linkedTaskId = String(s.taskId || '').trim() || undefined;
    const fallbackDate = extractDateCandidate(s.registrationDate);

    if (Number(s.downPayment) > 0) {
      result.push({
        sourceType: 'job_seeker',
        sourceId: s.id,
        sourceFeeId: 'down_payment',
        feeKind: 'down_payment',
        label: '계약금',
        amount: Number(s.downPayment),
        actualDepositDate: extractDateCandidate(s.downPaymentDate),
        fallbackDate,
        isPaidFlag: Boolean(s.isDownPaymentPaid || s.downPaymentDate),
        isReceivableType: false,
        isExpenseLike: false,
        customerName,
        managementNo,
        linkedOtherId: linkedTaskId,
      });
    }

    if (Number(s.balance) > 0) {
      result.push({
        sourceType: 'job_seeker',
        sourceId: s.id,
        sourceFeeId: 'balance',
        feeKind: 'balance',
        label: '잔금',
        amount: Number(s.balance),
        actualDepositDate: extractDateCandidate(s.balanceDate),
        fallbackDate,
        isPaidFlag: Boolean(s.isBalancePaid || s.balanceDate),
        isReceivableType: false,
        isExpenseLike: false,
        customerName,
        managementNo,
        linkedOtherId: linkedTaskId,
      });
    }

    if (Array.isArray(s.itemizedFees)) {
      s.itemizedFees.forEach((it: any, idx: number) => {
        const amt = Number(it.amount) || 0;
        if (amt <= 0) return;
        const label = String(it.label || '항목').trim();
        const labelLower = label.toLowerCase();
        const isExpenseLike =
          it.type === 'expense' ||
          it.category === 'expense' ||
          it.type === '환불' ||
          it.type === '매출조정' ||
          labelLower.includes('지출') ||
          labelLower.includes('정산') ||
          labelLower.includes('환불') ||
          labelLower.includes('매출조정') ||
          labelLower.includes('글로벌링크');

        const isReceivableType =
          it.type === 'receivable' ||
          it.feeType === 'RECEIVABLE' ||
          labelLower.includes('미수');

        result.push({
          sourceType: 'job_seeker',
          sourceId: s.id,
          sourceFeeId: String(it.id || `itemized_${idx}`),
          feeKind: 'itemized',
          label,
          amount: amt,
          actualDepositDate: extractDateCandidate(it.date || it.depositDate),
          fallbackDate: extractDateCandidate(it.dueDate) || fallbackDate,
          isPaidFlag: it.isPaid === true,
          isReceivableType,
          isExpenseLike,
          customerName,
          managementNo,
          linkedOtherId: linkedTaskId,
        });
      });
    }
  }

  return result;
}

/**
 * Comprehensive Read-Only Financial Data Audit & Dry-Run Classifier (Phase 1).
 * Performs ZERO writes/mutations.
 */
export function runFinanceDataAudit(input: FinanceAuditInput): FinanceAuditReport {
  const { transactions, receivables, tasks, jobSeekers, users, startDate, endDate } = input;
  const todayKst = input.todayKst || getKstDateString();
  const findings: AuditFinding[] = [];
  let seq = 1;

  const pushFinding = (f: Omit<AuditFinding, 'id'>) => {
    findings.push({ id: `AUDIT-${String(seq++).padStart(4, '0')}`, ...f });
  };

  const taskMap = new Map(tasks.map((t) => [t.id, t]));
  const seekerMap = new Map(jobSeekers.map((s) => [s.id, s]));

  // 1. Standard vs Legacy summaries
  const standardSummary = evaluateStandardFinanceSummary(transactions, {
    startDate,
    endDate,
    todayKst,
  });
  const legacyFinanceSummary = evaluateLegacyFinanceSummary({
    transactions,
    tasks,
    jobSeekers,
    startDate,
    endDate,
  });
  const legacyDashboardSummary = evaluateLegacyDashboardSummary({
    transactions,
    tasks,
    jobSeekers,
    startDate,
    endDate,
  });

  // Dashboard vs FinanceManagement divergence finding
  const dashFinIncomeDiff = legacyDashboardSummary.totalIncome - legacyFinanceSummary.totalIncome;
  const dashFinExpenseDiff = legacyDashboardSummary.totalExpense - legacyFinanceSummary.totalExpense;
  if (dashFinIncomeDiff !== 0 || dashFinExpenseDiff !== 0) {
    pushFinding({
      issueType: 'DASHBOARD_FINANCE_DIVERGENCE',
      severity: 'critical',
      actionBucket: 'NEEDS_REVIEW',
      collection: 'financial_transactions',
      documentId: `${startDate}~${endDate}`,
      currentValue: `대시보드(수입 ${legacyDashboardSummary.totalIncome.toLocaleString('ko-KR')} / 지출 ${legacyDashboardSummary.totalExpense.toLocaleString('ko-KR')}) vs 재무관리(수입 ${legacyFinanceSummary.totalIncome.toLocaleString('ko-KR')} / 지출 ${legacyFinanceSummary.totalExpense.toLocaleString('ko-KR')})`,
      expectedValue: `단일 표준 기준(수입 ${standardSummary.totalIncome.toLocaleString('ko-KR')} / 환불 ${standardSummary.totalRefund.toLocaleString('ko-KR')} / 지출 ${standardSummary.totalExpense.toLocaleString('ko-KR')})`,
      diffAmount: dashFinIncomeDiff - dashFinExpenseDiff,
      reason: '대시보드와 재무관리의 가상 거래 생성·중복 제거·취소 거래 필터링 로직이 달라 동일 기간 집계가 불일치합니다.',
    });
  }

  // 2. Inspect individual `financial_transactions`
  const activeTxBySourceKey = new Map<string, Array<Record<string, any>>>();
  const cancelledTxBySourceKey = new Map<string, Array<Record<string, any>>>();

  for (const tx of transactions) {
    const isCancelled = isTransactionCancelledOrDeleted(tx);
    const dateStr = extractDateCandidate(tx.date || tx.depositDate);
    const inPeriod = (!startDate || !dateStr || dateStr >= startDate) && (!endDate || !dateStr || dateStr <= endDate);

    // Track by composite source key (normalized sourceType + sourceId + sourceFeeId)
    const srcType = normalizeSourceType(tx.sourceType) || (tx.taskId ? 'task' : tx.jobSeekerId ? 'job_seeker' : '');
    const srcId = String(tx.sourceId || tx.taskId || tx.jobSeekerId || '').trim();
    const srcFeeId = String(tx.sourceFeeId || '').trim();
    if (srcType && srcId && srcFeeId) {
      const compositeKey = `${srcType}:${srcId}:${srcFeeId}`;
      const bucket = isCancelled ? cancelledTxBySourceKey : activeTxBySourceKey;
      const list = bucket.get(compositeKey) || [];
      list.push(tx);
      bucket.set(compositeKey, list);
    }

    if (isCancelled) continue;

    // 2a. Date & Amount validity check
    if (!isValidCalendarDate(dateStr)) {
      pushFinding({
        issueType: 'INVALID_DATE_OR_AMOUNT',
        severity: 'critical',
        actionBucket: 'NEEDS_REVIEW',
        collection: 'financial_transactions',
        documentId: tx.id,
        sourceType: srcType || undefined,
        sourceId: srcId || undefined,
        sourceFeeId: srcFeeId || undefined,
        customerName: tx.customerName,
        date: String(tx.date || ''),
        currentValue: `날짜=${String(tx.date || '(없음)')}`,
        expectedValue: '유효한 YYYY-MM-DD 실존 날짜',
        diffAmount: Math.abs(Number(tx.amount) || 0),
        reason: '거래 날짜 형식이 잘못되었거나 달력에 존재하지 않는 날짜입니다.',
      });
    }

    const amtCheck = parseStrictPositiveAmount(tx.amount);
    if (!amtCheck.valid) {
      pushFinding({
        issueType: 'INVALID_DATE_OR_AMOUNT',
        severity: 'critical',
        actionBucket: 'NEEDS_REVIEW',
        collection: 'financial_transactions',
        documentId: tx.id,
        sourceType: srcType || undefined,
        sourceId: srcId || undefined,
        sourceFeeId: srcFeeId || undefined,
        customerName: tx.customerName,
        date: dateStr,
        currentValue: `금액=${String(tx.amount)}`,
        expectedValue: '0보다 큰 유한 양수 금액',
        diffAmount: Number.isFinite(Number(tx.amount)) ? Number(tx.amount) : 0,
        reason: amtCheck.reason || '유효하지 않은 거래 금액입니다.',
      });
    }

    // 2b. Pending or Future-dated tx inside selected period
    if (inPeriod && isTransactionPending(tx)) {
      pushFinding({
        issueType: 'PENDING_OR_FUTURE_IN_CONFIRMED',
        severity: 'warning',
        actionBucket: 'KEEP',
        collection: 'financial_transactions',
        documentId: tx.id,
        sourceType: srcType || undefined,
        sourceId: srcId || undefined,
        sourceFeeId: srcFeeId || undefined,
        customerName: tx.customerName,
        date: dateStr,
        currentValue: `status=pending (기존 집계 포함: ${(Number(tx.amount) || 0).toLocaleString('ko-KR')}원)`,
        expectedValue: '확정 매출/지출 집계 제외 (예정 거래 유지)',
        diffAmount: Math.abs(Number(tx.amount) || 0),
        reason: '예정(pending) 상태 거래가 기존 집계에서 확정 매출/지출에 포함되어 있습니다.',
      });
    } else if (inPeriod && isValidCalendarDate(dateStr) && isFutureDate(dateStr, todayKst)) {
      pushFinding({
        issueType: 'PENDING_OR_FUTURE_IN_CONFIRMED',
        severity: 'warning',
        actionBucket: 'NEEDS_REVIEW',
        collection: 'financial_transactions',
        documentId: tx.id,
        sourceType: srcType || undefined,
        sourceId: srcId || undefined,
        sourceFeeId: srcFeeId || undefined,
        customerName: tx.customerName,
        date: dateStr,
        currentValue: `미래 거래일 ${dateStr} (기준일 ${todayKst})`,
        expectedValue: '확정 거래 여부 및 거래일 확인 필요',
        diffAmount: Math.abs(Number(tx.amount) || 0),
        reason: '미래 날짜로 등록된 완료 거래가 확정 매출/지출에 포함되어 있습니다.',
      });
    }

    // 2c. Explicit type vs legacy string heuristic mismatch
    const cls = classifyStandardTransaction(tx);
    if (cls.kind === 'invalid') {
      pushFinding({
        issueType: 'TYPE_OR_MEMO_MISMATCH',
        severity: 'critical',
        actionBucket: 'NEEDS_REVIEW',
        collection: 'financial_transactions',
        documentId: tx.id,
        customerName: tx.customerName,
        date: dateStr,
        currentValue: `type=${String(tx.type || '(없음)')}`,
        expectedValue: 'income | expense | refund 중 명시적 값',
        diffAmount: Math.abs(Number(tx.amount) || 0),
        reason: '거래 유형(type)이 유효하지 않아 표준 집계에서 제외됩니다.',
      });
    } else if (cls.legacyHeuristicWouldFlip) {
      pushFinding({
        issueType: 'TYPE_OR_MEMO_MISMATCH',
        severity: 'warning',
        actionBucket: 'NEEDS_REVIEW',
        collection: 'financial_transactions',
        documentId: tx.id,
        sourceType: srcType || undefined,
        sourceId: srcId || undefined,
        sourceFeeId: srcFeeId || undefined,
        customerName: tx.customerName,
        date: dateStr,
        currentValue: `type=income, category=${tx.category || ''}, memo=${tx.memo || ''}`,
        expectedValue: `표준: 수입 유지 / 기존: 키워드('${cls.matchedLegacyKeyword}')로 지출·환불 전환`,
        diffAmount: Math.abs(Number(tx.amount) || 0) * 2,
        reason: `수입(type=income) 거래이나 메모/분류에 '${cls.matchedLegacyKeyword}' 문자열이 포함되어 기존 집계에서 지출/환불로 오분류됩니다.`,
      });
    }

    // 2d. Broken source link or deleted parent task/seeker
    if (tx.taskId) {
      const parentTask = taskMap.get(tx.taskId);
      if (!parentTask) {
        pushFinding({
          issueType: 'SOURCE_LINK_ERROR',
          severity: 'warning',
          actionBucket: 'NEEDS_REVIEW',
          collection: 'financial_transactions',
          documentId: tx.id,
          sourceType: 'task',
          sourceId: tx.taskId,
          sourceFeeId: srcFeeId || undefined,
          customerName: tx.customerName,
          date: dateStr,
          currentValue: `taskId=${tx.taskId} (문서 미존재)`,
          expectedValue: '유효한 업무 연결 또는 수동 거래 확인',
          diffAmount: Math.abs(Number(tx.amount) || 0),
          reason: '연결된 업무(tasks) 문서가 존재하지 않습니다.',
        });
      } else if (parentTask.isDeleted) {
        pushFinding({
          issueType: 'SOURCE_LINK_ERROR',
          severity: 'critical',
          actionBucket: 'CANCEL',
          collection: 'financial_transactions',
          documentId: tx.id,
          sourceType: 'task',
          sourceId: tx.taskId,
          sourceFeeId: srcFeeId || undefined,
          customerName: tx.customerName,
          date: dateStr,
          currentValue: `삭제된 업무(${tx.taskId})의 활성 거래`,
          expectedValue: '업무 삭제에 따른 거래 취소 여부 확인',
          diffAmount: Math.abs(Number(tx.amount) || 0),
          reason: '원본 업무가 삭제(isDeleted=true)되었으나 연결된 재무 거래가 활성 상태로 남아 있습니다.',
        });
      }
    }

    if (tx.jobSeekerId && !tx.taskId) {
      const parentSeeker = seekerMap.get(tx.jobSeekerId);
      if (!parentSeeker) {
        pushFinding({
          issueType: 'SOURCE_LINK_ERROR',
          severity: 'warning',
          actionBucket: 'NEEDS_REVIEW',
          collection: 'financial_transactions',
          documentId: tx.id,
          sourceType: 'job_seeker',
          sourceId: tx.jobSeekerId,
          sourceFeeId: srcFeeId || undefined,
          customerName: tx.customerName,
          date: dateStr,
          currentValue: `jobSeekerId=${tx.jobSeekerId} (문서 미존재)`,
          expectedValue: '유효한 구직자 연결 확인',
          diffAmount: Math.abs(Number(tx.amount) || 0),
          reason: '연결된 외국인 구직자(foreign_job_seekers) 문서가 존재하지 않습니다.',
        });
      } else if (parentSeeker.isDeleted) {
        pushFinding({
          issueType: 'SOURCE_LINK_ERROR',
          severity: 'critical',
          actionBucket: 'CANCEL',
          collection: 'financial_transactions',
          documentId: tx.id,
          sourceType: 'job_seeker',
          sourceId: tx.jobSeekerId,
          sourceFeeId: srcFeeId || undefined,
          customerName: tx.customerName,
          date: dateStr,
          currentValue: `삭제된 구직자(${tx.jobSeekerId})의 활성 거래`,
          expectedValue: '구직자 삭제에 따른 거래 취소 여부 확인',
          diffAmount: Math.abs(Number(tx.amount) || 0),
          reason: '원본 외국인 구직자가 삭제(isDeleted=true)되었으나 연결된 재무 거래가 활성 상태로 남아 있습니다.',
        });
      }
    }

    // 2e. Legacy receivable-collection transaction missing sourceFeeId/sourceId
    if (
      String(tx.category || '').includes('미수금 수납') &&
      (!tx.sourceType || !tx.sourceId || !tx.sourceFeeId)
    ) {
      pushFinding({
        issueType: 'SOURCE_LINK_ERROR',
        severity: 'warning',
        actionBucket: 'UPDATE',
        collection: 'financial_transactions',
        documentId: tx.id,
        sourceType: srcType || undefined,
        sourceId: srcId || undefined,
        customerName: tx.customerName,
        date: dateStr,
        currentValue: `sourceType=${tx.sourceType || '(없음)'}, sourceId=${tx.sourceId || '(없음)'}, sourceFeeId=${tx.sourceFeeId || '(없음)'}`,
        expectedValue: '원본 미수금의 sourceType/sourceId/sourceFeeId 연결 보강',
        diffAmount: 0,
        reason: '미수금 수납 거래에 원본 연결 키가 누락되어 향후 업무/구직자 재저장 시 중복 수입이 생성될 위험이 있습니다.',
      });
    }
  }

  // 3. Duplicate active transactions sharing the exact same composite source key
  for (const [compositeKey, list] of activeTxBySourceKey.entries()) {
    if (list.length > 1) {
      const [srcType, srcId, srcFeeId] = compositeKey.split(':');
      const totalDupAmount = list.slice(1).reduce((s, x) => s + Math.abs(Number(x.amount) || 0), 0);
      const isReceivable = list.some((x) => String(x.category || '').includes('미수'));
      pushFinding({
        issueType: isReceivable ? 'RECEIVABLE_DUPLICATE_COLLECTION' : 'DUPLICATE_SUSPECT',
        severity: 'critical',
        actionBucket: 'NEEDS_REVIEW',
        collection: 'financial_transactions',
        documentId: list.map((x) => x.id).join(', '),
        sourceType: srcType,
        sourceId: srcId,
        sourceFeeId: srcFeeId,
        customerName: list[0]?.customerName,
        date: list[0]?.date,
        currentValue: `동일 원본 키(${compositeKey})로 ${list.length}건 활성 거래 존재`,
        expectedValue: '1건만 유지 (나머지 중복 여부 확인 후 취소 검토)',
        diffAmount: totalDupAmount,
        reason: '동일한 업무/구직자 수임료 항목이 재무 원장에 중복 등록되어 있습니다.',
      });
    }
  }

  // 4. Cross-check Source Fees (tasks & foreign_job_seekers) vs `financial_transactions` & `financial_receivables`
  const sourceFees = extractSourceFees(tasks, jobSeekers);
  const matchedActiveReceivables = new Set<string>();

  // Check Task + JobSeeker shared fee duplication risk
  const feesByLinkedPair = new Map<string, ExtractedSourceFee[]>();
  for (const fee of sourceFees) {
    if (fee.linkedOtherId) {
      const pairKey =
        fee.sourceType === 'task'
          ? `pair:${fee.sourceId}:${fee.linkedOtherId}:${fee.sourceFeeId}`
          : `pair:${fee.linkedOtherId}:${fee.sourceId}:${fee.sourceFeeId}`;
      const list = feesByLinkedPair.get(pairKey) || [];
      list.push(fee);
      feesByLinkedPair.set(pairKey, list);
    }
  }
  for (const [pairKey, pairFees] of feesByLinkedPair.entries()) {
    const hasTask = pairFees.some((f) => f.sourceType === 'task');
    const hasSeeker = pairFees.some((f) => f.sourceType === 'job_seeker');
    if (hasTask && hasSeeker) {
      const taskFee = pairFees.find((f) => f.sourceType === 'task')!;
      const seekerFee = pairFees.find((f) => f.sourceType === 'job_seeker')!;
      if (taskFee.amount === seekerFee.amount) {
        pushFinding({
          issueType: 'DUPLICATE_SUSPECT',
          severity: 'warning',
          actionBucket: 'NEEDS_REVIEW',
          collection: 'tasks / foreign_job_seekers',
          documentId: `${taskFee.sourceId} <-> ${seekerFee.sourceId}`,
          sourceType: 'task',
          sourceId: taskFee.sourceId,
          sourceFeeId: taskFee.sourceFeeId,
          customerName: taskFee.customerName,
          date: taskFee.actualDepositDate || seekerFee.actualDepositDate,
          currentValue: `업무(${taskFee.amount.toLocaleString('ko-KR')}원) & 구직자(${seekerFee.amount.toLocaleString('ko-KR')}원) 양쪽 모두 보유`,
          expectedValue: '연결된 업무-구직자 간 동일 수임료 1회만 원장 반영',
          diffAmount: taskFee.amount,
          reason: `연결된 업무와 외국인 구직자 문서 양쪽에 동일 항목(${pairKey})이 존재하여 이중 매출 반영 위험이 있습니다.`,
        });
      }
    }
  }

  for (const fee of sourceFees) {
    const compositeKey = `${fee.sourceType}:${fee.sourceId}:${fee.sourceFeeId}`;
    const matchingActive = activeTxBySourceKey.get(compositeKey) || [];
    const matchingCancelled = cancelledTxBySourceKey.get(compositeKey) || [];
    const hasValidDepositDate = isValidCalendarDate(fee.actualDepositDate);

    // 4a. Cancelled/deleted resurrection risk
    if (matchingActive.length === 0 && matchingCancelled.length > 0 && fee.feeKind === 'itemized') {
      pushFinding({
        issueType: 'DELETED_OR_CANCELLED_RESURRECTION',
        severity: 'critical',
        actionBucket: 'NEEDS_REVIEW',
        collection: fee.sourceType === 'task' ? 'tasks' : 'foreign_job_seekers',
        documentId: fee.sourceId,
        sourceType: fee.sourceType,
        sourceId: fee.sourceId,
        sourceFeeId: fee.sourceFeeId,
        customerName: fee.customerName,
        date: fee.actualDepositDate || fee.fallbackDate,
        currentValue: `원장 거래 취소/삭제됨(${matchingCancelled.map((x) => x.id).join(',')}), 원본 항목 잔존`,
        expectedValue: '취소/삭제 거래가 가상 거래로 부활하지 않도록 차단',
        diffAmount: fee.amount,
        reason: '재무 원장에서 삭제/취소된 거래가 원본 itemizedFees에 남아 있어 기존 대시보드/재무관리에서 가상 거래로 재집계됩니다.',
      });
    }

    // 4b. Virtual transaction without actual deposit date
    if (!hasValidDepositDate && fee.feeKind === 'itemized' && fee.fallbackDate && matchingActive.length === 0) {
      const inPeriod =
        (!startDate || fee.fallbackDate >= startDate) &&
        (!endDate || fee.fallbackDate <= endDate);
      if (inPeriod) {
        pushFinding({
          issueType: 'VIRTUAL_WITHOUT_DEPOSIT_DATE',
          severity: 'critical',
          actionBucket: 'KEEP',
          collection: fee.sourceType === 'task' ? 'tasks' : 'foreign_job_seekers',
          documentId: fee.sourceId,
          sourceType: fee.sourceType,
          sourceId: fee.sourceId,
          sourceFeeId: fee.sourceFeeId,
          customerName: fee.customerName,
          date: fee.fallbackDate,
          currentValue: `실제 입금일 없음 (대체일 ${fee.fallbackDate}로 기존 집계 포함: ${fee.amount.toLocaleString('ko-KR')}원)`,
          expectedValue: '실제 입금일 없는 미입금 항목은 확정 매출 제외',
          diffAmount: fee.amount,
          reason: '실제 입금일/결제일이 없으나 계약일·접수일·예정일·등록일로 대체되어 기존 화면에서 완료 거래로 집계되고 있습니다.',
        });
      }
    }

    // 4c. Paid source fee with valid depositDate missing from `financial_transactions`
    if (hasValidDepositDate && matchingActive.length === 0 && matchingCancelled.length === 0) {
      // Check if an unlinked receivable-collection transaction exists for same customer/date/amount
      const looseMatch = transactions.find(
        (tx) =>
          !isTransactionCancelledOrDeleted(tx) &&
          extractDateCandidate(tx.date) === fee.actualDepositDate &&
          Math.abs(Number(tx.amount) || 0) === fee.amount &&
          String(tx.customerName || '').trim().toLowerCase() === fee.customerName.toLowerCase()
      );

      if (looseMatch) {
        pushFinding({
          issueType: 'SOURCE_LINK_ERROR',
          severity: 'warning',
          actionBucket: 'UPDATE',
          collection: 'financial_transactions',
          documentId: looseMatch.id,
          sourceType: fee.sourceType,
          sourceId: fee.sourceId,
          sourceFeeId: fee.sourceFeeId,
          customerName: fee.customerName,
          date: fee.actualDepositDate,
          currentValue: `원장 거래(${looseMatch.id}) 존재하나 sourceId/sourceFeeId 미연결`,
          expectedValue: `sourceType=${fee.sourceType}, sourceId=${fee.sourceId}, sourceFeeId=${fee.sourceFeeId} 연결`,
          diffAmount: 0,
          reason: '동일 고객·날짜·금액의 원장 거래가 존재하나 원본 연결 키가 비어 있어 자동 연결 여부를 확인해야 합니다.',
        });
      } else {
        pushFinding({
          issueType: 'MISSING_LEDGER_SYNC',
          severity: 'critical',
          actionBucket: 'ADD',
          collection: 'financial_transactions',
          documentId: `${fee.sourceType}:${fee.sourceId}:${fee.sourceFeeId}`,
          sourceType: fee.sourceType,
          sourceId: fee.sourceId,
          sourceFeeId: fee.sourceFeeId,
          customerName: fee.customerName,
          date: fee.actualDepositDate,
          currentValue: `원장 미반영 (${fee.label} ${fee.amount.toLocaleString('ko-KR')}원, 입금일 ${fee.actualDepositDate})`,
          expectedValue: `financial_transactions에 ${fee.isExpenseLike ? '지출' : '수입'} 거래 추가 검토`,
          diffAmount: fee.amount,
          reason: '원본 업무/구직자 수임료에 실제 입금일이 입력되어 있으나 financial_transactions 원장에 반영되지 않았습니다.',
        });
      }
    }

    // 4d. Amount / Date mismatch against active ledger tx
    if (matchingActive.length === 1) {
      const tx = matchingActive[0];
      const txAmount = Math.abs(Number(tx.amount) || 0);
      const txDate = extractDateCandidate(tx.date || tx.depositDate);

      if (txAmount !== fee.amount) {
        pushFinding({
          issueType: 'AMOUNT_MISMATCH',
          severity: 'critical',
          actionBucket: 'UPDATE',
          collection: 'financial_transactions',
          documentId: tx.id,
          sourceType: fee.sourceType,
          sourceId: fee.sourceId,
          sourceFeeId: fee.sourceFeeId,
          customerName: fee.customerName,
          date: txDate,
          currentValue: `원장 ${txAmount.toLocaleString('ko-KR')}원`,
          expectedValue: `원본 ${fee.amount.toLocaleString('ko-KR')}원`,
          diffAmount: fee.amount - txAmount,
          reason: '원본 수임료 금액과 financial_transactions 원장 금액이 일치하지 않습니다.',
        });
      }

      if (hasValidDepositDate && txDate && txDate !== fee.actualDepositDate) {
        pushFinding({
          issueType: 'DATE_MISMATCH',
          severity: 'warning',
          actionBucket: 'UPDATE',
          collection: 'financial_transactions',
          documentId: tx.id,
          sourceType: fee.sourceType,
          sourceId: fee.sourceId,
          sourceFeeId: fee.sourceFeeId,
          customerName: fee.customerName,
          date: txDate,
          currentValue: `원장 거래일 ${txDate}`,
          expectedValue: `원본 입금일 ${fee.actualDepositDate}`,
          diffAmount: 0,
          reason: '원본 수임료 입금일과 financial_transactions 거래일이 일치하지 않습니다.',
        });
      }
    }

    // 4e. Receivable status mismatch (`isPaid` vs `actualDepositDate` vs `financial_receivables`)
    if (fee.isReceivableType) {
      const matchedRec = receivables.find(
        (r) =>
          (r.sourceId === fee.sourceId || r.taskId === fee.sourceId || r.jobSeekerId === fee.sourceId) &&
          r.sourceFeeId === fee.sourceFeeId
      );
      if (matchedRec) matchedActiveReceivables.add(matchedRec.id);

      // Flag internal inconsistency: isPaid=true but no depositDate, or depositDate present but isPaid=false
      if (fee.isPaidFlag && !hasValidDepositDate) {
        pushFinding({
          issueType: 'RECEIVABLE_STATUS_MISMATCH',
          severity: 'warning',
          actionBucket: 'NEEDS_REVIEW',
          collection: fee.sourceType === 'task' ? 'tasks' : 'foreign_job_seekers',
          documentId: fee.sourceId,
          sourceType: fee.sourceType,
          sourceId: fee.sourceId,
          sourceFeeId: fee.sourceFeeId,
          customerName: fee.customerName,
          currentValue: 'isPaid=true 이나 실제 입금일(date) 없음',
          expectedValue: '실제 입금일 입력 또는 미수금 상태(isPaid=false) 확인',
          diffAmount: fee.amount,
          reason: '수납 완료로 표시되었으나 실제 입금일이 비어 있습니다.',
        });
      } else if (!fee.isPaidFlag && hasValidDepositDate) {
        pushFinding({
          issueType: 'RECEIVABLE_STATUS_MISMATCH',
          severity: 'warning',
          actionBucket: 'UPDATE',
          collection: fee.sourceType === 'task' ? 'tasks' : 'foreign_job_seekers',
          documentId: fee.sourceId,
          sourceType: fee.sourceType,
          sourceId: fee.sourceId,
          sourceFeeId: fee.sourceFeeId,
          customerName: fee.customerName,
          date: fee.actualDepositDate,
          currentValue: `입금일(${fee.actualDepositDate}) 존재하나 isPaid=false`,
          expectedValue: '수납 완료(isPaid=true) 상태 일치 필요',
          diffAmount: fee.amount,
          reason: '입금일이 입력되어 있으나 미수금 항목이 미수납(isPaid=false)으로 남아 있어 미수금 현황과 불일치합니다.',
        });
      }

      if (matchedRec) {
        const recIsUnpaid = matchedRec.status === 'UNPAID' && matchedRec.isActive !== false && !matchedRec.isDeleted;
        const sourceIsPaid = fee.isPaidFlag || hasValidDepositDate || matchingActive.length > 0;
        if (sourceIsPaid && recIsUnpaid) {
          pushFinding({
            issueType: 'RECEIVABLE_STATUS_MISMATCH',
            severity: 'critical',
            actionBucket: 'UPDATE',
            collection: 'financial_receivables',
            documentId: matchedRec.id,
            sourceType: fee.sourceType,
            sourceId: fee.sourceId,
            sourceFeeId: fee.sourceFeeId,
            customerName: fee.customerName,
            date: fee.actualDepositDate,
            currentValue: 'financial_receivables status=UNPAID',
            expectedValue: '원본/원장 수납 완료에 맞춰 status=PAID, isActive=false 갱신',
            diffAmount: fee.amount,
            reason: '수납 완료되었으나 financial_receivables 문서가 여전히 미수(UNPAID) 상태로 남아 있습니다.',
          });
        }
      }
    }
  }

  // 4f. Orphan UNPAID records in `financial_receivables` whose parent is deleted or missing
  for (const rec of receivables) {
    if (rec.isDeleted || rec.isActive === false || rec.status !== 'UNPAID') continue;
    if (matchedActiveReceivables.has(rec.id)) continue;

    const recSourceType = normalizeSourceType(rec.sourceType);
    const parentDeleted =
      (recSourceType === 'task' && (!taskMap.has(rec.sourceId) || taskMap.get(rec.sourceId)?.isDeleted)) ||
      (recSourceType === 'job_seeker' && (!seekerMap.has(rec.sourceId) || seekerMap.get(rec.sourceId)?.isDeleted));

    if (parentDeleted) {
      pushFinding({
        issueType: 'RECEIVABLE_STATUS_MISMATCH',
        severity: 'warning',
        actionBucket: 'CANCEL',
        collection: 'financial_receivables',
        documentId: rec.id,
        sourceType: rec.sourceType,
        sourceId: rec.sourceId,
        sourceFeeId: rec.sourceFeeId,
        customerName: rec.customerName,
        currentValue: `원본 삭제/미존재 상태의 활성 미수금(${(Number(rec.amount) || 0).toLocaleString('ko-KR')}원)`,
        expectedValue: '미수금 취소(CANCELLED) 처리 검토',
        diffAmount: Math.abs(Number(rec.amount) || 0),
        reason: '원본 업무 또는 구직자가 삭제되었으나 financial_receivables 미수금이 활성 상태로 남아 있습니다.',
      });
    }
  }

  // 5. Fee component overlap check (`totalFee` vs `downPayment + balance + income itemizedFees`)
  for (const t of tasks) {
    if (t.isDeleted) continue;
    const totalFee = Number(t.totalFee) || 0;
    const dp = Number(t.downPayment) || 0;
    const bal = Number(t.balance) || 0;
    const incomeItemizedSum = Array.isArray(t.itemizedFees)
      ? t.itemizedFees.reduce((s: number, it: any) => {
          const labelLower = String(it.label || '').toLowerCase();
          const isExp =
            it.type === 'expense' ||
            it.category === 'expense' ||
            labelLower.includes('지출') ||
            labelLower.includes('환불') ||
            labelLower.includes('정산');
          return isExp ? s : s + (Number(it.amount) || 0);
        }, 0)
      : 0;

    if (totalFee > 0 && dp + bal > 0 && incomeItemizedSum > 0 && dp + bal + incomeItemizedSum > totalFee) {
      pushFinding({
        issueType: 'FEE_COMPONENT_OVERLAP',
        severity: 'warning',
        actionBucket: 'NEEDS_REVIEW',
        collection: 'tasks',
        documentId: t.id,
        sourceType: 'task',
        sourceId: t.id,
        customerName: t.customerName || t.customerNameKor,
        currentValue: `계약금+잔금(${(dp + bal).toLocaleString('ko-KR')}원) + 항목별수입(${incomeItemizedSum.toLocaleString('ko-KR')}원) > 총수임료(${totalFee.toLocaleString('ko-KR')}원)`,
        expectedValue: '계약금·잔금·항목별 수임료 중복 입력 여부 확인',
        diffAmount: dp + bal + incomeItemizedSum - totalFee,
        reason: '계약금/잔금 필드와 itemizedFees 항목이 중복 입력되어 총 수임료를 초과할 가능성이 있습니다.',
      });
    }
  }

  // 6. Employee Settlement & Distribution Rate Audit
  const employeeSettlement = evaluateStandardEmployeeSettlement(
    transactions,
    users,
    standardSummary.netProfit,
    { startDate, endDate, todayKst }
  );

  for (const u of users) {
    const rate = u.distributionRate;
    if (rate !== undefined && rate !== null) {
      if (typeof rate !== 'number' || !Number.isFinite(rate) || rate < 0 || rate > 100) {
        pushFinding({
          issueType: 'DISTRIBUTION_RATE_ERROR',
          severity: 'critical',
          actionBucket: 'NEEDS_REVIEW',
          collection: 'users',
          documentId: String(u.uid || u.id || ''),
          customerName: u.displayName,
          currentValue: `distributionRate=${String(rate)}`,
          expectedValue: '0 ~ 100 범위의 숫자',
          diffAmount: 0,
          reason: '사원 배분율이 허용 범위(0~100%)를 벗어났습니다.',
        });
      } else if (u.disabled && rate > 0) {
        pushFinding({
          issueType: 'DISTRIBUTION_RATE_ERROR',
          severity: 'warning',
          actionBucket: 'NEEDS_REVIEW',
          collection: 'users',
          documentId: String(u.uid || u.id || ''),
          customerName: u.displayName,
          currentValue: `비활성(disabled) 계정에 배분율 ${rate}% 설정됨`,
          expectedValue: '퇴사/비활성 사원 배분 대상 제외 또는 0% 정리 확인',
          diffAmount: 0,
          reason: '비활성 계정에 수익 배분율이 남아 있습니다.',
        });
      }
    }
  }

  if (!employeeSettlement.rateSumValid) {
    pushFinding({
      issueType: 'DISTRIBUTION_RATE_ERROR',
      severity: 'warning',
      actionBucket: 'NEEDS_REVIEW',
      collection: 'users',
      documentId: 'distribution_rate_sum',
      currentValue: `활성 사원 배분율 합계 ${employeeSettlement.totalDistributionRate}%`,
      expectedValue: '합계 100% (또는 회사 유보율 정책 확정)',
      diffAmount: 0,
      reason: '활성 사원의 수익 배분율 합계가 100%와 다릅니다.',
    });
  }

  for (const txId of employeeSettlement.ambiguousExpenseIds) {
    const tx = transactions.find((t) => t.id === txId);
    pushFinding({
      issueType: 'PERSONAL_EXPENSE_AMBIGUOUS',
      severity: 'critical',
      actionBucket: 'NEEDS_REVIEW',
      collection: 'financial_transactions',
      documentId: txId,
      customerName: tx?.customerName,
      date: extractDateCandidate(tx?.date),
      currentValue: `결제수단/계좌='${tx?.bankAccount || ''}' (2명 이상 사원 중복 매칭)`,
      expectedValue: '명시적 employeeId 지정 필요 (이중 정산 방지)',
      diffAmount: Math.abs(Number(tx?.amount) || 0),
      reason: '동명이인 또는 부분 문자열 일치로 2명 이상의 사원에게 매칭되어 기존 정산에서 이중 지급될 위험이 있습니다.',
    });
  }

  for (const txId of employeeSettlement.unidentifiedExpenseIds) {
    const tx = transactions.find((t) => t.id === txId);
    pushFinding({
      issueType: 'PERSONAL_EXPENSE_UNIDENTIFIED',
      severity: 'info',
      actionBucket: 'NEEDS_REVIEW',
      collection: 'financial_transactions',
      documentId: txId,
      customerName: tx?.customerName,
      date: extractDateCandidate(tx?.date),
      currentValue: `결제수단/계좌='${tx?.bankAccount || ''}' (매칭 사원 없음)`,
      expectedValue: '법인 결제수단 또는 사원 귀속(employeeId) 확인',
      diffAmount: Math.abs(Number(tx?.amount) || 0),
      reason: '법인 계좌 키워드 및 사원 정보와 모두 일치하지 않는 지출 결제수단입니다.',
    });
  }

  // Aggregate counters
  const bucketCounts: Record<AuditActionBucket, number> = {
    KEEP: 0,
    ADD: 0,
    UPDATE: 0,
    CANCEL: 0,
    NEEDS_REVIEW: 0,
  };
  const issueTypeCounts: Partial<Record<AuditIssueType, number>> = {};
  const severityCounts: Record<AuditSeverity, number> = {
    critical: 0,
    warning: 0,
    info: 0,
  };

  for (const f of findings) {
    bucketCounts[f.actionBucket]++;
    issueTypeCounts[f.issueType] = (issueTypeCounts[f.issueType] || 0) + 1;
    severityCounts[f.severity]++;
  }

  const payerAudit = buildLegacyVsStandardPayerAuditReport(
    transactions,
    users.map((u) => ({
      uid: String(u.uid || u.id || ''),
      displayName: u.displayName,
      name: (u as any).name,
      email: u.email,
      role: u.role,
      status: (u as any).status,
      disabled: u.disabled,
      distributionRate: u.distributionRate,
      bankName: u.bankName,
      accountNumber: u.accountNumber,
    })),
    { startDate, endDate }
  );

  return {
    generatedAt: new Date().toISOString(),
    period: { startDate, endDate, todayKst },
    readOnly: true,
    inputCounts: {
      transactions: transactions.length,
      receivables: receivables.length,
      tasks: tasks.length,
      jobSeekers: jobSeekers.length,
      users: users.length,
    },
    standardSummary,
    legacyFinanceSummary,
    legacyDashboardSummary,
    deltas: {
      financeVsStandardIncome: legacyFinanceSummary.totalIncome - standardSummary.totalIncome,
      financeVsStandardExpense: legacyFinanceSummary.totalExpense - standardSummary.totalExpense,
      financeVsStandardNetProfit: legacyFinanceSummary.netProfit - standardSummary.netProfit,
      dashboardVsFinanceIncome: legacyDashboardSummary.totalIncome - legacyFinanceSummary.totalIncome,
      dashboardVsFinanceExpense: legacyDashboardSummary.totalExpense - legacyFinanceSummary.totalExpense,
      dashboardVsFinanceNetProfit: legacyDashboardSummary.netProfit - legacyFinanceSummary.netProfit,
    },
    employeeSettlement,
    payerAudit,
    findings,
    bucketCounts,
    issueTypeCounts,
    severityCounts,
  };
}
