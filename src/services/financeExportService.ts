import { PDFDocument, PDFFont, rgb } from 'pdf-lib';
import * as XLSX from 'xlsx';
import { embedKoreanFont } from '../utils/pdfFontLoader';
import { formatCurrency } from '../lib/utils';
import {
  ExpensePayerTransactionLike,
  ExpensePayerUser,
  ExpenseSettlementMode,
  calculateEmployeeSettlementAmounts,
  getUserDisplayName,
  isExpenseAttributedToEmployee,
  isUserDisabled,
  resolveExpensePayerAttribution,
  summarizeUnidentifiedExpenses,
} from './expensePayerService';
import { isTestAccountUser, isTestRecord } from '../utils/testAccount';
import { normalizeIncomeCategory } from './financeCategoryService';
import type { FinancialTransaction } from '../types/finance';

export interface UnifiedFinanceExportItem {
  id: string;
  type: 'income' | 'expense' | 'receivable';
  date: string;
  displayTypeLabel: string;
  badgeStyle?: string;
  customerOrTaskName: string;
  itemLabel: string;
  amount: number;
  status: string;
  depositOrPaymentDate: string;
  memo: string;
  sourceType?: 'transaction' | 'task' | 'job_seeker';
  taskId?: string;
}

export interface FinanceExportSummary {
  selectedTypes: ('income' | 'expense' | 'receivable')[];
  selectedTypesLabel: string;
  totalIncome: number;
  totalExpense: number;
  netProfit: number | null;
  totalReceivable: number;
  incomeCount: number;
  expenseCount: number;
  receivableCount: number;
  totalCount: number;
  hasIncome: boolean;
  hasExpense: boolean;
  hasReceivable: boolean;
  showNetProfit: boolean;
}

export interface EmployeeSettlementItem {
  uid: string;
  name: string;
  distributionRate: number;
  baseSettlementAmount: number;
  personalExpenseAmount: number;
  finalSettlementAmount: number;
  bankName: string;
  accountNumber: string;
  expenseCount: number;
}

export interface EmployeeSettlementSummary {
  employees: EmployeeSettlementItem[];
  totalDistributionRate: number;
  isRateValid: boolean;
  totalBaseSettlement: number;
  totalPersonalExpense: number;
  totalFinalSettlement: number;
  netProfitUsed: number;
  unidentifiedExpenseCount: number;
  unidentifiedExpenseAmount: number;
}

/**
 * Unified expense-to-employee matcher shared across Dashboard, FinanceManagement, PDF & Excel.
 * - New transactions with expensePayerType strictly obey UID / COMPANY / EXCLUDED rules.
 * - Excludes pending/cancelled/deleted/inactive transactions and non-business expenses (refunds, internal transfers, payouts).
 * - Prevents multi-employee double reimbursement even for legacy bankAccount records.
 */
export function isExpenseMatchedToUser(
  tx: ExpensePayerTransactionLike,
  user: ExpensePayerUser,
  allUsers?: ExpensePayerUser[],
  mode: ExpenseSettlementMode = 'TRANSITION_COMPAT'
): boolean {
  const pool = allUsers && allUsers.length > 0 ? allUsers : [user];
  return isExpenseAttributedToEmployee(tx, user.uid, pool, mode);
}

/**
 * Common summary function for employee settlement calculation.
 * Reused by Dashboard, FinanceManagement UI, PDF, and Excel export.
 */
export function buildEmployeeSettlementSummary({
  users,
  netProfit,
  expenseTransactions,
  mode = 'TRANSITION_COMPAT',
  excludedTestUids,
}: {
  users: ExpensePayerUser[];
  netProfit: number;
  expenseTransactions: ExpensePayerTransactionLike[];
  mode?: ExpenseSettlementMode;
  excludedTestUids?: ReadonlySet<string>;
}): EmployeeSettlementSummary {
  const testUidSet = new Set<string>(excludedTestUids ? Array.from(excludedTestUids) : []);
  (users || []).forEach((u) => {
    if (u?.uid && isTestAccountUser(u)) {
      testUidSet.add(u.uid);
    }
  });

  const allUsers = (users || []).filter((u) => u && !isTestAccountUser(u) && !testUidSet.has(u.uid));
  const activeUsers = allUsers.filter((u) => !isUserDisabled(u));
  const userByUid = new Map<string, ExpensePayerUser>();
  allUsers.forEach((u) => {
    if (u.uid) userByUid.set(u.uid, u);
  });

  const eligibleExpenses = (expenseTransactions || []).filter(
    (tx) => !isTestRecord(tx as any, testUidSet)
  );

  // Resolve each expense transaction ONCE -> guarantees zero multi-employee double reimbursement
  const expensesByUid = new Map<string, { amount: number; count: number; fallbackName?: string }>();
  for (const tx of eligibleExpenses) {
    const attr = resolveExpensePayerAttribution(tx, allUsers, mode);
    if (attr.reimbursable && attr.employeeUid) {
      if (testUidSet.has(attr.employeeUid)) continue;
      const prev = expensesByUid.get(attr.employeeUid) || { amount: 0, count: 0 };
      expensesByUid.set(attr.employeeUid, {
        amount: prev.amount + Math.abs(Number(tx.amount) || 0),
        count: prev.count + 1,
        fallbackName: prev.fallbackName || attr.employeeName || undefined,
      });
    }
  }

  // Include active users PLUS any retired/disabled/deleted employee who has attributed expenses in this period (never test accounts)
  const targetUserMap = new Map<string, ExpensePayerUser>();
  activeUsers.forEach((u) => {
    if (u.uid) targetUserMap.set(u.uid, u);
  });
  expensesByUid.forEach((entry, uid) => {
    if (testUidSet.has(uid)) return;
    if (!targetUserMap.has(uid)) {
      const historical = userByUid.get(uid);
      if (historical && isTestAccountUser(historical)) return;
      targetUserMap.set(
        uid,
        historical || {
          uid,
          displayName: entry.fallbackName || '이전 사원',
          disabled: true,
          distributionRate: 0,
        }
      );
    }
  });

  const employees: EmployeeSettlementItem[] = [];
  let totalDistributionRate = 0;
  let totalBaseSettlement = 0;
  let totalPersonalExpense = 0;
  let totalFinalSettlement = 0;

  targetUserMap.forEach((user) => {
    const disabled = isUserDisabled(user);
    const rate =
      !disabled && typeof user.distributionRate === 'number' && Number.isFinite(user.distributionRate)
        ? user.distributionRate
        : 0;

    const expEntry = expensesByUid.get(user.uid) || { amount: 0, count: 0 };
    const calc = calculateEmployeeSettlementAmounts(netProfit, rate, expEntry.amount);

    totalDistributionRate += rate;
    totalBaseSettlement += calc.baseSettlementAmount;
    totalPersonalExpense += calc.personalExpenseAmount;
    totalFinalSettlement += calc.finalSettlementAmount;

    const baseName = getUserDisplayName(user) || expEntry.fallbackName || '미등록';
    employees.push({
      uid: user.uid,
      name: disabled ? `${baseName} (퇴사/비활성)` : baseName,
      distributionRate: rate,
      baseSettlementAmount: calc.baseSettlementAmount,
      personalExpenseAmount: calc.personalExpenseAmount,
      finalSettlementAmount: calc.finalSettlementAmount,
      bankName: user.bankName || '-',
      accountNumber: user.accountNumber || '-',
      expenseCount: expEntry.count,
    });
  });

  // Sort employees: higher distribution rate first, then alphabetically by name
  employees.sort((a, b) => {
    if (b.distributionRate !== a.distributionRate) {
      return b.distributionRate - a.distributionRate;
    }
    return a.name.localeCompare(b.name, 'ko-KR');
  });

  const roundedRate = Math.round(totalDistributionRate * 100) / 100;
  const isRateValid = Math.abs(roundedRate - 100) < 0.01;
  const unidentified = summarizeUnidentifiedExpenses(eligibleExpenses, allUsers);

  return {
    employees,
    totalDistributionRate: roundedRate,
    isRateValid,
    totalBaseSettlement,
    totalPersonalExpense,
    totalFinalSettlement,
    netProfitUsed: netProfit,
    unidentifiedExpenseCount: unidentified.count,
    unidentifiedExpenseAmount: unidentified.totalAmount,
  };
}

/**
 * Common summary function for both PDF and Excel export.
 * Computes strictly from the filtered on-screen items to guarantee 100% agreement.
 */
export function buildFinanceExportSummary(
  items: UnifiedFinanceExportItem[],
  selectedTypes: ('income' | 'expense' | 'receivable')[] = ['income', 'expense', 'receivable']
): FinanceExportSummary {
  let totalIncome = 0;
  let totalExpense = 0;
  let totalReceivable = 0;
  let incomeCount = 0;
  let expenseCount = 0;
  let receivableCount = 0;

  for (const item of items) {
    if (
      (item as any).isDeleted ||
      (item as any).status === 'CANCELLED' ||
      (item as any).status === 'cancelled' ||
      (item as any).status === '취소' ||
      (item as any).status === 'CANCEL' ||
      (item as any).isActive === false
    ) {
      continue;
    }
    const amt = Number(item.amount) || 0;
    const isRefund =
      (item.type as any) === 'refund' ||
      (item as any).displayTypeLabel === '환불' ||
      item.itemLabel?.includes('환불') ||
      item.itemLabel?.includes('매출조정');

    if (item.type === 'expense' || isRefund) {
      totalExpense += amt;
      expenseCount++;
    } else if (item.type === 'income') {
      totalIncome += amt;
      incomeCount++;
    } else if (item.type === 'receivable') {
      totalReceivable += amt;
      receivableCount++;
    }
  }

  const hasIncome = selectedTypes.includes('income');
  const hasExpense = selectedTypes.includes('expense');
  const hasReceivable = selectedTypes.includes('receivable');

  // 순이익 규칙: 총 수입 - 총 지출 (단, 수입/지출 중 한쪽만 선택된 보고서에서는 오해 방지를 위해 순이익 숨김)
  const showNetProfit = hasIncome && hasExpense;
  const netProfit = showNetProfit ? totalIncome - totalExpense : null;

  const typeLabels: string[] = [];
  if (hasIncome) typeLabels.push('수입');
  if (hasExpense) typeLabels.push('지출');
  if (hasReceivable) typeLabels.push('미수금');
  const selectedTypesLabel = typeLabels.join(' · ') || '선택 없음';

  return {
    selectedTypes,
    selectedTypesLabel,
    totalIncome,
    totalExpense,
    netProfit,
    totalReceivable,
    incomeCount,
    expenseCount,
    receivableCount,
    totalCount: items.length,
    hasIncome,
    hasExpense,
    hasReceivable,
    showNetProfit,
  };
}

/**
 * Generate formatted filename for exports: 정산현황_YYYYMMDD_YYYYMMDD.ext
 */
export function getFinanceExportFilename(startDate?: string, endDate?: string, ext: 'pdf' | 'xlsx' = 'xlsx'): string {
  const cleanDate = (d?: string) => (d ? d.replace(/[^0-9]/g, '') : '');
  const s = cleanDate(startDate) || '전체';
  const e = cleanDate(endDate) || new Date().toISOString().slice(0, 10).replace(/-/g, '');
  return `정산현황_${s}_${e}.${ext}`;
}

function resolveOfficeName(companyName?: string): string {
  const explicit = companyName?.trim();
  if (explicit) return explicit;
  try {
    const cached =
      typeof localStorage !== 'undefined'
        ? localStorage.getItem('cached_company_name')?.trim()
        : '';
    if (cached) return cached;
  } catch {
    // ignore storage errors
  }
  return 'NAMU';
}

interface MonthBounds {
  year: number;
  month: number; // 1..12
  key: string; // YYYY-MM
  startDate: string; // YYYY-MM-01
  endDate: string; // YYYY-MM-DD
  label: string; // YYYY년 M월
}

function buildMonthBounds(year: number, month: number): MonthBounds {
  const lastDay = new Date(year, month, 0).getDate();
  const mm = String(month).padStart(2, '0');
  const key = `${year}-${mm}`;
  return {
    year,
    month,
    key,
    startDate: `${key}-01`,
    endDate: `${key}-${String(lastDay).padStart(2, '0')}`,
    label: `${year}년 ${month}월`,
  };
}

function resolveComparisonMonths(endDate?: string): { base: MonthBounds; prev: MonthBounds } {
  let year: number;
  let month: number;
  const match = String(endDate || '').trim().match(/^(\d{4})[-./](\d{1,2})/);
  if (match) {
    const parsedYear = Number(match[1]);
    const parsedMonth = Number(match[2]);
    if (parsedYear >= 1970 && parsedMonth >= 1 && parsedMonth <= 12) {
      year = parsedYear;
      month = parsedMonth;
    } else {
      const now = new Date();
      year = now.getFullYear();
      month = now.getMonth() + 1;
    }
  } else {
    const now = new Date();
    year = now.getFullYear();
    month = now.getMonth() + 1;
  }

  const prevYear = month === 1 ? year - 1 : year;
  const prevMonth = month === 1 ? 12 : month - 1;
  return {
    base: buildMonthBounds(year, month),
    prev: buildMonthBounds(prevYear, prevMonth),
  };
}

function normalizeDatePrefix(raw?: string): string {
  const clean = String(raw || '').trim();
  if (!clean || clean === '-') return '';
  const m = clean.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
  if (m) {
    return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  }
  return clean.slice(0, 10);
}

function isCancelledRecord(tx: any): boolean {
  const status = String(tx?.status || '');
  return Boolean(
    tx?.isDeleted ||
      status === 'CANCELLED' ||
      status === 'cancelled' ||
      status === '취소' ||
      status === 'CANCEL' ||
      tx?.isActive === false
  );
}

function isRefundRecord(tx: any): boolean {
  return Boolean(
    tx?.type === 'refund' ||
      tx?.incomeType === '환불/매출조정' ||
      tx?.expenseType === '환불/매출조정' ||
      tx?.displayTypeLabel === '환불' ||
      tx?.category?.includes('환불') ||
      tx?.category?.includes('매출조정') ||
      tx?.itemLabel?.includes('환불') ||
      tx?.itemLabel?.includes('매출조정') ||
      tx?.memo?.includes('환불') ||
      tx?.memo?.includes('매출조정')
  );
}

interface MonthlyComparisonAggregate {
  incomeTotal: number;
  expenseTotal: number;
  netProfit: number;
  incomeByCategory: Record<string, number>;
  expenseByCategory: Record<string, number>;
}

function aggregateMonthFromRecords(
  records: any[],
  bounds: MonthBounds,
  excludedTestUids?: ReadonlySet<string>
): MonthlyComparisonAggregate {
  let incomeTotal = 0;
  let expenseTotal = 0;
  const incomeByCategory: Record<string, number> = {};
  const expenseByCategory: Record<string, number> = {};

  for (const tx of records) {
    if (!tx) continue;
    if (isCancelledRecord(tx)) continue;
    if (isTestRecord(tx, excludedTestUids)) continue;

    const dateStr = normalizeDatePrefix(tx.date);
    if (!dateStr || dateStr < bounds.startDate || dateStr > bounds.endDate) continue;

    const amt = Math.abs(Number(tx.amount) || 0);
    const refund = isRefundRecord(tx);
    const rawCategory =
      typeof tx.category === 'string' && tx.category.trim()
        ? tx.category.trim()
        : typeof tx.itemLabel === 'string' && tx.itemLabel.trim()
          ? tx.itemLabel.trim()
          : '';

    if (refund || tx.type === 'expense') {
      expenseTotal += amt;
      const cat = rawCategory || '환불/매출조정';
      expenseByCategory[cat] = (expenseByCategory[cat] || 0) + amt;
    } else if (tx.type === 'income') {
      incomeTotal += amt;
      const cat = normalizeIncomeCategory(rawCategory) || '수임료';
      incomeByCategory[cat] = (incomeByCategory[cat] || 0) + amt;
    }
  }

  return {
    incomeTotal,
    expenseTotal,
    netProfit: incomeTotal - expenseTotal,
    incomeByCategory,
    expenseByCategory,
  };
}

interface CategoryComparisonRow {
  category: string;
  baseAmount: number;
  prevAmount: number;
  sharePct: number;
  isOther?: boolean;
}

function buildCategoryComparisonRows(
  baseMap: Record<string, number>,
  prevMap: Record<string, number>,
  topLimit = 6
): CategoryComparisonRow[] {
  const baseTotal = Object.values(baseMap).reduce((sum, v) => sum + v, 0);
  const allKeys = Array.from(new Set([...Object.keys(baseMap), ...Object.keys(prevMap)]));

  const nonOtherEntries: { category: string; baseAmount: number; prevAmount: number }[] = [];
  let otherBase = 0;
  let otherPrev = 0;
  let hasExplicitOther = false;

  for (const key of allKeys) {
    const b = baseMap[key] || 0;
    const p = prevMap[key] || 0;
    if (b === 0 && p === 0) continue;
    if (key.trim() === '기타') {
      otherBase += b;
      otherPrev += p;
      hasExplicitOther = true;
    } else {
      nonOtherEntries.push({ category: key, baseAmount: b, prevAmount: p });
    }
  }

  nonOtherEntries.sort((a, b) => {
    if (b.baseAmount !== a.baseAmount) return b.baseAmount - a.baseAmount;
    if (b.prevAmount !== a.prevAmount) return b.prevAmount - a.prevAmount;
    return a.category.localeCompare(b.category, 'ko-KR');
  });

  const rows: CategoryComparisonRow[] = nonOtherEntries.slice(0, topLimit).map((e) => ({
    ...e,
    sharePct: baseTotal > 0 ? (e.baseAmount / baseTotal) * 100 : 0,
  }));

  const overflow = nonOtherEntries.slice(topLimit);
  for (const e of overflow) {
    otherBase += e.baseAmount;
    otherPrev += e.prevAmount;
  }

  if (overflow.length > 0 || (hasExplicitOther && (otherBase > 0 || otherPrev > 0))) {
    rows.push({
      category: '기타',
      baseAmount: otherBase,
      prevAmount: otherPrev,
      sharePct: baseTotal > 0 ? (otherBase / baseTotal) * 100 : 0,
      isOther: true,
    });
  }

  return rows;
}

function formatSignedDelta(diff: number, prev: number): string {
  if (diff === 0 && prev === 0) return '-';
  if (diff === 0) return '변동 없음';
  const sign = diff > 0 ? '+' : '-';
  const absAmt = formatCurrency(Math.abs(diff));
  if (prev === 0) {
    return `${sign}${absAmt} (신규)`;
  }
  const pct = (Math.abs(diff) / Math.abs(prev)) * 100;
  const pctText = pct >= 100 ? pct.toFixed(0) : pct.toFixed(1);
  return `${sign}${absAmt} (${sign}${pctText}%)`;
}

function formatCompactDeltaBadge(base: number, prev: number): string {
  const diff = base - prev;
  if (diff === 0) return prev === 0 ? '-' : '0.0%';
  if (prev === 0) return diff > 0 ? '신규' : '-';
  const sign = diff > 0 ? '+' : '-';
  const pct = (Math.abs(diff) / Math.abs(prev)) * 100;
  const pctText = pct >= 100 ? pct.toFixed(0) : pct.toFixed(1);
  return `${sign}${pctText}%`;
}

/**
 * Text wrapping helper supporting multi-line layout with line limit and truncation
 */
function wrapText(text: string, maxWidth: number, font: PDFFont, fontSize: number, maxLines = 2): string[] {
  if (!text) return ['-'];
  const clean = String(text).replace(/[\r\n\t]+/g, ' ').trim();
  if (!clean) return ['-'];

  const words = clean.split(' ');
  const lines: string[] = [];
  let currentLine = '';

  for (const word of words) {
    const testLine = currentLine ? `${currentLine} ${word}` : word;
    const width = font.widthOfTextAtSize(testLine, fontSize);
    if (width <= maxWidth) {
      currentLine = testLine;
    } else {
      if (currentLine) {
        lines.push(currentLine);
        currentLine = word;
      } else {
        let subWord = '';
        for (const char of word) {
          if (font.widthOfTextAtSize(subWord + char, fontSize) <= maxWidth) {
            subWord += char;
          } else {
            lines.push(subWord);
            subWord = char;
            if (lines.length >= maxLines) break;
          }
        }
        currentLine = subWord;
      }
    }
    if (lines.length >= maxLines) break;
  }

  if (currentLine && lines.length < maxLines) {
    lines.push(currentLine);
  }

  if (lines.length > maxLines) {
    lines.length = maxLines;
  }

  if (lines.length > 0) {
    const lastIdx = lines.length - 1;
    let lastLine = lines[lastIdx];
    if (font.widthOfTextAtSize(lastLine, fontSize) > maxWidth) {
      while (lastLine.length > 0 && font.widthOfTextAtSize(lastLine + '…', fontSize) > maxWidth) {
        lastLine = lastLine.slice(0, -1);
      }
      lines[lastIdx] = lastLine + '…';
    }
  }

  return lines.length ? lines : ['-'];
}

/**
 * Export Settlement Report as A4 Landscape PDF
 * Includes Employee Settlement section at the end when requested.
 */
export async function exportSettlementToPdf({
  items,
  selectedTypes,
  startDate,
  endDate,
  includeEmployeeSettlement = false,
  employeeSettlementSummary,
  companyName,
  comparisonTransactions,
  excludedTestUids,
}: {
  items: UnifiedFinanceExportItem[];
  selectedTypes: ('income' | 'expense' | 'receivable')[];
  startDate?: string;
  endDate?: string;
  includeEmployeeSettlement?: boolean;
  employeeSettlementSummary?: EmployeeSettlementSummary;
  companyName?: string;
  comparisonTransactions?: FinancialTransaction[];
  excludedTestUids?: ReadonlySet<string>;
}): Promise<void> {
  const summary = buildFinanceExportSummary(items, selectedTypes);
  const officeName = resolveOfficeName(companyName);

  const pdfDoc = await PDFDocument.create();
  const font = await embedKoreanFont(pdfDoc);

  // A4 Landscape dimensions: 841.89 x 595.28 pt
  const PAGE_WIDTH = 841.89;
  const PAGE_HEIGHT = 595.28;
  const MARGIN_X = 36;
  const MARGIN_TOP = 32;
  const MARGIN_BOTTOM = 32;
  const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2; // 769.89 pt

  const COLUMNS = [
    { key: 'date', label: '날짜', width: 65, align: 'center' },
    { key: 'type', label: '구분', width: 45, align: 'center' },
    { key: 'customerOrTaskName', label: '고객 / 업무', width: 165, align: 'left' },
    { key: 'itemLabel', label: '항목', width: 110, align: 'left' },
    { key: 'amount', label: '금액', width: 95, align: 'right' },
    { key: 'status', label: '상태', width: 45, align: 'center' },
    { key: 'depositOrPaymentDate', label: '입금/지급일', width: 80, align: 'left' },
    { key: 'memo', label: '메모', width: 164.89, align: 'left' },
  ] as const;

  const HEADER_ROW_HEIGHT = 24;

  let currentPage = pdfDoc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
  let currentY = PAGE_HEIGHT - MARGIN_TOP;

  const drawText = (
    page: typeof currentPage,
    text: string,
    x: number,
    y: number,
    size: number,
    color = rgb(0.12, 0.15, 0.2),
    align: 'left' | 'center' | 'right' = 'left'
  ) => {
    let startX = x;
    const textWidth = font.widthOfTextAtSize(text, size);
    if (align === 'right') {
      startX = x - textWidth;
    } else if (align === 'center') {
      startX = x - textWidth / 2;
    }
    page.drawText(text, {
      x: startX,
      y,
      size,
      font,
      color,
    });
  };

  // 1. Report Header
  drawText(currentPage, '정산현황 보고서', MARGIN_X, currentY - 18, 19, rgb(0.08, 0.12, 0.22));
  const subtitleText =
    summary.selectedTypes.length > 0
      ? `월간 재무 정산 및 ${summary.selectedTypesLabel} 통합 명세서`
      : '월간 재무 정산 명세서';
  drawText(currentPage, subtitleText, MARGIN_X, currentY - 30, 8, rgb(0.48, 0.53, 0.6));

  const now = new Date();
  const printDateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const dateRangeStr = `조회기간: ${startDate || '전체'} ~ ${endDate || '전체'}`;
  const headerRightMeta = `출력일시: ${printDateStr}`;

  drawText(currentPage, dateRangeStr, PAGE_WIDTH - MARGIN_X, currentY - 10, 9, rgb(0.15, 0.2, 0.28), 'right');
  drawText(currentPage, headerRightMeta, PAGE_WIDTH - MARGIN_X, currentY - 24, 8, rgb(0.48, 0.53, 0.6), 'right');

  currentY -= 38;

  currentPage.drawLine({
    start: { x: MARGIN_X, y: currentY },
    end: { x: PAGE_WIDTH - MARGIN_X, y: currentY },
    thickness: 1,
    color: rgb(0.82, 0.85, 0.9),
  });
  currentY -= 12;

  // 2. Summary KPI Cards (render ONLY checked types; remaining cards fill full width)
  const CARD_HEIGHT = 50;
  const CARD_GAP = 10;

  const summaryCards: {
    title: string;
    value: string;
    sub: string;
    bg: [number, number, number];
    border: [number, number, number];
    titleColor: [number, number, number];
    valColor: [number, number, number];
  }[] = [];

  if (summary.hasIncome) {
    summaryCards.push({
      title: '총 수입',
      value: formatCurrency(summary.totalIncome),
      sub: `수입 내역 ${summary.incomeCount}건`,
      bg: [0.96, 0.98, 1.0],
      border: [0.8, 0.88, 0.98],
      titleColor: [0.12, 0.38, 0.88],
      valColor: [0.08, 0.28, 0.72],
    });
  }

  if (summary.hasExpense) {
    summaryCards.push({
      title: '총 지출',
      value: formatCurrency(summary.totalExpense),
      sub: `지출 내역 ${summary.expenseCount}건`,
      bg: [1.0, 0.96, 0.97],
      border: [0.98, 0.82, 0.85],
      titleColor: [0.85, 0.15, 0.25],
      valColor: [0.78, 0.1, 0.2],
    });
  }

  if (summary.showNetProfit && summary.netProfit !== null) {
    summaryCards.push({
      title: '순이익 (수입 - 지출)',
      value: formatCurrency(summary.netProfit),
      sub: summary.netProfit >= 0 ? '흑자 정산' : '적자 정산',
      bg: [0.95, 0.99, 0.96],
      border: [0.78, 0.92, 0.82],
      titleColor: [0.05, 0.55, 0.3],
      valColor: summary.netProfit < 0 ? [0.8, 0.1, 0.1] : [0.04, 0.48, 0.25],
    });
  }

  if (summary.hasReceivable) {
    summaryCards.push({
      title: '총 미수금 (별도)',
      value: formatCurrency(summary.totalReceivable),
      sub: `미수금 ${summary.receivableCount}건 (순이익 별도)`,
      bg: [1.0, 0.98, 0.94],
      border: [0.98, 0.88, 0.76],
      titleColor: [0.85, 0.45, 0.05],
      valColor: [0.75, 0.38, 0.02],
    });
  }

  if (summaryCards.length > 0) {
    const CARD_WIDTH =
      (CONTENT_WIDTH - CARD_GAP * (summaryCards.length - 1)) / summaryCards.length;

    summaryCards.forEach((c, idx) => {
      const cardX = MARGIN_X + idx * (CARD_WIDTH + CARD_GAP);
      const cardY = currentY - CARD_HEIGHT;

      currentPage.drawRectangle({
        x: cardX,
        y: cardY,
        width: CARD_WIDTH,
        height: CARD_HEIGHT,
        color: rgb(c.bg[0], c.bg[1], c.bg[2]),
        borderColor: rgb(c.border[0], c.border[1], c.border[2]),
        borderWidth: 0.75,
      });

      drawText(
        currentPage,
        c.title,
        cardX + 10,
        cardY + CARD_HEIGHT - 14,
        8.5,
        rgb(c.titleColor[0], c.titleColor[1], c.titleColor[2])
      );

      drawText(
        currentPage,
        c.value,
        cardX + 10,
        cardY + 14,
        12.5,
        rgb(c.valColor[0], c.valColor[1], c.valColor[2])
      );

      drawText(
        currentPage,
        c.sub,
        cardX + CARD_WIDTH - 8,
        cardY + 14,
        7,
        rgb(0.5, 0.55, 0.62),
        'right'
      );
    });

    currentY -= CARD_HEIGHT + 14;
  }

  // Table Header Drawing Function
  const drawTableHeader = (page: typeof currentPage, y: number) => {
    page.drawRectangle({
      x: MARGIN_X,
      y: y - HEADER_ROW_HEIGHT,
      width: CONTENT_WIDTH,
      height: HEADER_ROW_HEIGHT,
      color: rgb(0.94, 0.95, 0.97),
      borderColor: rgb(0.82, 0.85, 0.9),
      borderWidth: 0.75,
    });

    let currentX = MARGIN_X;
    COLUMNS.forEach((col) => {
      const textY = y - HEADER_ROW_HEIGHT + 7.5;
      let textX = currentX;
      if (col.align === 'center') textX += col.width / 2;
      else if (col.align === 'right') textX += col.width - 8;
      else textX += 8;

      drawText(page, col.label, textX, textY, 8.5, rgb(0.25, 0.3, 0.38), col.align);
      currentX += col.width;
    });

    return y - HEADER_ROW_HEIGHT;
  };

  // Initial Table Header
  currentY = drawTableHeader(currentPage, currentY);

  // Table Body Rows
  if (items.length === 0) {
    currentY -= 36;
    drawText(currentPage, '조회된 거래 및 미수금 내역이 없습니다.', PAGE_WIDTH / 2, currentY + 14, 9.5, rgb(0.55, 0.6, 0.65), 'center');
  } else {
    items.forEach((item, index) => {
      const customerLines = wrapText(item.customerOrTaskName, 165 - 14, font, 8, 2);
      const memoLines = wrapText(item.memo, 164.89 - 14, font, 7.5, 2);
      const isMultiLine = customerLines.length > 1 || memoLines.length > 1;
      const rowHeight = isMultiLine ? 30 : 22;

      // Check page break
      if (currentY - rowHeight < MARGIN_BOTTOM + 20) {
        currentPage = pdfDoc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
        currentY = PAGE_HEIGHT - MARGIN_TOP;

        drawText(currentPage, '정산현황 보고서 (상세내역 계속)', MARGIN_X, currentY - 12, 10.5, rgb(0.3, 0.35, 0.42));
        drawText(currentPage, dateRangeStr, PAGE_WIDTH - MARGIN_X, currentY - 12, 8, rgb(0.5, 0.55, 0.6), 'right');
        currentY -= 20;

        currentY = drawTableHeader(currentPage, currentY);
      }

      const rowY = currentY - rowHeight;
      const isEven = index % 2 === 1;

      currentPage.drawRectangle({
        x: MARGIN_X,
        y: rowY,
        width: CONTENT_WIDTH,
        height: rowHeight,
        color: isEven ? rgb(0.985, 0.99, 0.995) : rgb(1, 1, 1),
        borderColor: rgb(0.9, 0.92, 0.94),
        borderWidth: 0.5,
      });

      let currentX = MARGIN_X;
      COLUMNS.forEach((col) => {
        let textColor = rgb(0.18, 0.22, 0.28);

        if (col.key === 'date') {
          const textY = rowY + (rowHeight - 8) / 2 + 1;
          drawText(currentPage, item.date, currentX + col.width / 2, textY, 8, textColor, 'center');
        } else if (col.key === 'type') {
          if (item.type === 'income') textColor = rgb(0.12, 0.38, 0.88);
          else if (item.type === 'expense') textColor = rgb(0.88, 0.15, 0.25);
          else if (item.type === 'receivable') textColor = rgb(0.85, 0.45, 0.05);
          const textY = rowY + (rowHeight - 8) / 2 + 1;
          drawText(currentPage, item.displayTypeLabel, currentX + col.width / 2, textY, 8, textColor, 'center');
        } else if (col.key === 'customerOrTaskName') {
          if (customerLines.length === 1) {
            const textY = rowY + (rowHeight - 8) / 2 + 1;
            drawText(currentPage, customerLines[0], currentX + 8, textY, 8, textColor, 'left');
          } else {
            drawText(currentPage, customerLines[0], currentX + 8, rowY + rowHeight - 11, 8, textColor, 'left');
            drawText(currentPage, customerLines[1], currentX + 8, rowY + 5, 7.5, rgb(0.35, 0.4, 0.45), 'left');
          }
        } else if (col.key === 'itemLabel') {
          const textY = rowY + (rowHeight - 8) / 2 + 1;
          const labelText = wrapText(item.itemLabel, col.width - 12, font, 8, 1)[0];
          drawText(currentPage, labelText, currentX + 6, textY, 8, textColor, 'left');
        } else if (col.key === 'amount') {
          if (item.type === 'income') textColor = rgb(0.12, 0.38, 0.88);
          else if (item.type === 'expense') textColor = rgb(0.88, 0.15, 0.25);
          else if (item.type === 'receivable') textColor = rgb(0.85, 0.45, 0.05);
          const textY = rowY + (rowHeight - 8.5) / 2 + 1;
          drawText(currentPage, formatCurrency(item.amount), currentX + col.width - 8, textY, 8.5, textColor, 'right');
        } else if (col.key === 'status') {
          const textY = rowY + (rowHeight - 8) / 2 + 1;
          drawText(currentPage, item.status, currentX + col.width / 2, textY, 8, rgb(0.35, 0.4, 0.48), 'center');
        } else if (col.key === 'depositOrPaymentDate') {
          const textY = rowY + (rowHeight - 8) / 2 + 1;
          const dateText = wrapText(item.depositOrPaymentDate, col.width - 10, font, 7.5, 1)[0];
          drawText(currentPage, dateText, currentX + 6, textY, 7.5, rgb(0.35, 0.4, 0.48), 'left');
        } else if (col.key === 'memo') {
          if (memoLines.length === 1) {
            const textY = rowY + (rowHeight - 7.5) / 2 + 1;
            drawText(currentPage, memoLines[0], currentX + 6, textY, 7.5, rgb(0.35, 0.4, 0.45), 'left');
          } else {
            drawText(currentPage, memoLines[0], currentX + 6, rowY + rowHeight - 11, 7.5, rgb(0.35, 0.4, 0.45), 'left');
            drawText(currentPage, memoLines[1], currentX + 6, rowY + 5, 7, rgb(0.5, 0.55, 0.6), 'left');
          }
        }

        currentX += col.width;
      });

      currentY -= rowHeight;
    });
  }

  // =========================================================================
  // 3. Employee Settlement Section (사원별 정산내역) - When Option is ON
  // =========================================================================
  if (includeEmployeeSettlement && employeeSettlementSummary && employeeSettlementSummary.employees.length > 0) {
    const EMP_COLUMNS = [
      { key: 'name', label: '사원명', width: 75, align: 'left' },
      { key: 'distributionRate', label: '배분율', width: 55, align: 'center' },
      { key: 'baseSettlementAmount', label: '기본 정산액', width: 105, align: 'right' },
      { key: 'personalExpenseAmount', label: '개인지출 환급액', width: 105, align: 'right' },
      { key: 'finalSettlementAmount', label: '최종 정산액', width: 115, align: 'right' },
      { key: 'bankName', label: '은행명', width: 85, align: 'left' },
      { key: 'accountNumber', label: '계좌번호', width: 229.89, align: 'left' },
    ] as const;

    const estimatedEmpHeight = 65 + (employeeSettlementSummary.employees.length + 2) * 22;

    // Check if we should start on a fresh page or fit on current page
    if (currentY - estimatedEmpHeight < MARGIN_BOTTOM + 20) {
      currentPage = pdfDoc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
      currentY = PAGE_HEIGHT - MARGIN_TOP;
    } else {
      currentY -= 25;
    }

    // Section Header Banner
    drawText(currentPage, '■ 사원별 정산내역 (수익 배분 및 개인지출 환급)', MARGIN_X, currentY - 14, 12, rgb(0.08, 0.12, 0.22));
    const formulaStr = `* 기본 정산액 = 당기 순이익(${formatCurrency(employeeSettlementSummary.netProfitUsed)}) × 배분율(%)  |  최종 정산액 = 기본 정산액 + 개인지출 환급액`;
    drawText(currentPage, formulaStr, MARGIN_X + 260, currentY - 14, 7.5, rgb(0.45, 0.5, 0.58));
    currentY -= 22;

    // Validation Warning Banner if Rate Sum !== 100%
    if (!employeeSettlementSummary.isRateValid) {
      currentPage.drawRectangle({
        x: MARGIN_X,
        y: currentY - 20,
        width: CONTENT_WIDTH,
        height: 20,
        color: rgb(1.0, 0.95, 0.92),
        borderColor: rgb(0.98, 0.75, 0.65),
        borderWidth: 0.75,
      });
      drawText(
        currentPage,
        `⚠️ 경고: 등록된 사원 배분율 합계가 ${employeeSettlementSummary.totalDistributionRate}%입니다 (100% 불일치). 관리자 설정에서 배분율을 확인하십시오.`,
        MARGIN_X + 8,
        currentY - 14,
        8,
        rgb(0.85, 0.35, 0.05)
      );
      currentY -= 26;
    }

    // Employee Table Header
    currentPage.drawRectangle({
      x: MARGIN_X,
      y: currentY - HEADER_ROW_HEIGHT,
      width: CONTENT_WIDTH,
      height: HEADER_ROW_HEIGHT,
      color: rgb(0.92, 0.94, 0.97),
      borderColor: rgb(0.78, 0.82, 0.88),
      borderWidth: 0.75,
    });

    let empX = MARGIN_X;
    EMP_COLUMNS.forEach((col) => {
      const textY = currentY - HEADER_ROW_HEIGHT + 7.5;
      let textX = empX;
      if (col.align === 'center') textX += col.width / 2;
      else if (col.align === 'right') textX += col.width - 8;
      else textX += 8;

      drawText(currentPage, col.label, textX, textY, 8.5, rgb(0.2, 0.25, 0.35), col.align);
      empX += col.width;
    });

    currentY -= HEADER_ROW_HEIGHT;

    // Employee Rows
    employeeSettlementSummary.employees.forEach((emp, eIdx) => {
      if (currentY - 22 < MARGIN_BOTTOM + 20) {
        currentPage = pdfDoc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
        currentY = PAGE_HEIGHT - MARGIN_TOP;
      }

      const rowY = currentY - 22;
      const isEven = eIdx % 2 === 1;

      currentPage.drawRectangle({
        x: MARGIN_X,
        y: rowY,
        width: CONTENT_WIDTH,
        height: 22,
        color: isEven ? rgb(0.985, 0.99, 0.995) : rgb(1, 1, 1),
        borderColor: rgb(0.9, 0.92, 0.94),
        borderWidth: 0.5,
      });

      let colX = MARGIN_X;
      EMP_COLUMNS.forEach((col) => {
        const textY = rowY + 7;
        if (col.key === 'name') {
          drawText(currentPage, emp.name, colX + 8, textY, 8.5, rgb(0.12, 0.15, 0.2), 'left');
        } else if (col.key === 'distributionRate') {
          drawText(currentPage, `${emp.distributionRate}%`, colX + col.width / 2, textY, 8.5, rgb(0.15, 0.35, 0.75), 'center');
        } else if (col.key === 'baseSettlementAmount') {
          drawText(currentPage, formatCurrency(emp.baseSettlementAmount), colX + col.width - 8, textY, 8.5, rgb(0.2, 0.25, 0.3), 'right');
        } else if (col.key === 'personalExpenseAmount') {
          drawText(currentPage, formatCurrency(emp.personalExpenseAmount), colX + col.width - 8, textY, 8.5, rgb(0.78, 0.15, 0.25), 'right');
        } else if (col.key === 'finalSettlementAmount') {
          drawText(currentPage, formatCurrency(emp.finalSettlementAmount), colX + col.width - 8, textY, 9, rgb(0.05, 0.5, 0.25), 'right');
        } else if (col.key === 'bankName') {
          drawText(currentPage, emp.bankName, colX + 8, textY, 8, rgb(0.3, 0.35, 0.4), 'left');
        } else if (col.key === 'accountNumber') {
          drawText(currentPage, emp.accountNumber, colX + 8, textY, 8, rgb(0.3, 0.35, 0.4), 'left');
        }
        colX += col.width;
      });

      currentY -= 22;
    });

    // Employee Table Total Summary Row
    currentPage.drawRectangle({
      x: MARGIN_X,
      y: currentY - 24,
      width: CONTENT_WIDTH,
      height: 24,
      color: rgb(0.93, 0.96, 1.0),
      borderColor: rgb(0.75, 0.85, 0.98),
      borderWidth: 0.75,
    });

    let sumX = MARGIN_X;
    EMP_COLUMNS.forEach((col) => {
      const textY = currentY - 24 + 7.5;
      if (col.key === 'name') {
        drawText(currentPage, '합계', sumX + 8, textY, 9, rgb(0.1, 0.25, 0.6), 'left');
      } else if (col.key === 'distributionRate') {
        drawText(currentPage, `${employeeSettlementSummary.totalDistributionRate}%`, sumX + col.width / 2, textY, 9, rgb(0.1, 0.25, 0.6), 'center');
      } else if (col.key === 'baseSettlementAmount') {
        drawText(currentPage, formatCurrency(employeeSettlementSummary.totalBaseSettlement), sumX + col.width - 8, textY, 9, rgb(0.1, 0.25, 0.6), 'right');
      } else if (col.key === 'personalExpenseAmount') {
        drawText(currentPage, formatCurrency(employeeSettlementSummary.totalPersonalExpense), sumX + col.width - 8, textY, 9, rgb(0.75, 0.1, 0.2), 'right');
      } else if (col.key === 'finalSettlementAmount') {
        drawText(currentPage, formatCurrency(employeeSettlementSummary.totalFinalSettlement), sumX + col.width - 8, textY, 9.5, rgb(0.04, 0.48, 0.25), 'right');
      } else {
        drawText(currentPage, '-', sumX + 8, textY, 8, rgb(0.5, 0.55, 0.6), 'left');
      }
      sumX += col.width;
    });

    currentY -= 24;
  }

  // =========================================================================
  // 4. Last Page: 전월 비교 분석 (After Employee Settlement if present)
  // =========================================================================
  if (summary.hasIncome || summary.hasExpense) {
    const { base: baseMonth, prev: prevMonth } = resolveComparisonMonths(endDate);
    const sourceRecords: any[] =
      comparisonTransactions && comparisonTransactions.length > 0
        ? comparisonTransactions
        : items;

    const baseAgg = aggregateMonthFromRecords(sourceRecords, baseMonth, excludedTestUids);
    const prevAgg = aggregateMonthFromRecords(sourceRecords, prevMonth, excludedTestUids);

    const cmpPage = pdfDoc.addPage([PAGE_WIDTH, PAGE_HEIGHT]);
    let cmpY = PAGE_HEIGHT - MARGIN_TOP;

    // Header
    const analysisPageTitle =
      summary.hasIncome && summary.hasExpense
        ? '수입, 지출 분석'
        : summary.hasIncome
          ? '수입 분석'
          : '지출 분석';
    drawText(cmpPage, analysisPageTitle, MARGIN_X, cmpY - 18, 17, rgb(0.08, 0.12, 0.22));
    drawText(
      cmpPage,
      '1일부터 말일 기준',
      PAGE_WIDTH - MARGIN_X,
      cmpY - 18,
      8,
      rgb(0.5, 0.55, 0.62),
      'right'
    );
    cmpY -= 28;

    cmpPage.drawLine({
      start: { x: MARGIN_X, y: cmpY },
      end: { x: PAGE_WIDTH - MARGIN_X, y: cmpY },
      thickness: 1,
      color: rgb(0.82, 0.85, 0.9),
    });
    cmpY -= 12;

    // Top Card: Two-month comparison bar chart (only checked types)
    const chartMetrics: {
      label: string;
      prevValue: number;
      baseValue: number;
      baseColor: [number, number, number];
      prevColor: [number, number, number];
      baseNegColor?: [number, number, number];
      prevNegColor?: [number, number, number];
    }[] = [];

    if (summary.hasIncome) {
      chartMetrics.push({
        label: '수입',
        prevValue: prevAgg.incomeTotal,
        baseValue: baseAgg.incomeTotal,
        baseColor: [0.14, 0.42, 0.88],
        prevColor: [0.72, 0.83, 0.97],
      });
    }
    if (summary.hasExpense) {
      chartMetrics.push({
        label: '지출',
        prevValue: prevAgg.expenseTotal,
        baseValue: baseAgg.expenseTotal,
        baseColor: [0.86, 0.2, 0.28],
        prevColor: [0.96, 0.76, 0.79],
      });
    }
    if (summary.showNetProfit) {
      chartMetrics.push({
        label: '순이익',
        prevValue: prevAgg.netProfit,
        baseValue: baseAgg.netProfit,
        baseColor: [0.06, 0.56, 0.34],
        prevColor: [0.68, 0.89, 0.79],
        baseNegColor: [0.8, 0.16, 0.2],
        prevNegColor: [0.95, 0.73, 0.75],
      });
    }

    const CHART_BOX_HEIGHT = 204;
    const chartBoxBottom = cmpY - CHART_BOX_HEIGHT;

    cmpPage.drawRectangle({
      x: MARGIN_X,
      y: chartBoxBottom,
      width: CONTENT_WIDTH,
      height: CHART_BOX_HEIGHT,
      color: rgb(0.995, 0.997, 1),
      borderColor: rgb(0.84, 0.87, 0.91),
      borderWidth: 0.75,
    });

    // Chart title & legend
    drawText(cmpPage, '주요 지표 전월 비교', MARGIN_X + 14, cmpY - 18, 10.5, rgb(0.12, 0.16, 0.24));

    const legendPrimary = summary.hasIncome
      ? rgb(0.14, 0.42, 0.88)
      : rgb(0.86, 0.2, 0.28);
    const legendSecondary = summary.hasIncome
      ? rgb(0.72, 0.83, 0.97)
      : rgb(0.96, 0.76, 0.79);

    const legendRightX = PAGE_WIDTH - MARGIN_X - 14;
    const baseLegendLabel = `기준월 (${baseMonth.label})`;
    const prevLegendLabel = `비교월 (${prevMonth.label})`;
    drawText(cmpPage, baseLegendLabel, legendRightX, cmpY - 17, 7.5, rgb(0.25, 0.3, 0.38), 'right');
    const baseLegendW = font.widthOfTextAtSize(baseLegendLabel, 7.5);
    cmpPage.drawRectangle({
      x: legendRightX - baseLegendW - 13,
      y: cmpY - 17.5,
      width: 9,
      height: 7,
      color: legendPrimary,
    });
    const prevTextRight = legendRightX - baseLegendW - 24;
    drawText(cmpPage, prevLegendLabel, prevTextRight, cmpY - 17, 7.5, rgb(0.45, 0.5, 0.58), 'right');
    const prevLegendW = font.widthOfTextAtSize(prevLegendLabel, 7.5);
    cmpPage.drawRectangle({
      x: prevTextRight - prevLegendW - 13,
      y: cmpY - 17.5,
      width: 9,
      height: 7,
      color: legendSecondary,
    });

    // Compute scale supporting negative values below baseline
    const plotLeft = MARGIN_X + 26;
    const plotRight = PAGE_WIDTH - MARGIN_X - 26;
    const plotWidth = plotRight - plotLeft;
    const plotTop = cmpY - 38;
    const plotBottom = chartBoxBottom + 36;

    const allVals: number[] = [];
    chartMetrics.forEach((m) => {
      allVals.push(m.prevValue, m.baseValue);
    });
    const maxPos = Math.max(0, ...allVals);
    const maxNeg = Math.max(0, ...allVals.map((v) => -v));
    const totalSpan = maxPos + maxNeg;

    const valuePad = 15;
    const usableTop = plotTop - (maxPos > 0 ? valuePad : 6);
    const usableBottom = plotBottom + (maxNeg > 0 ? valuePad : 0);
    const usableHeight = Math.max(24, usableTop - usableBottom);
    const zeroY =
      totalSpan > 0
        ? usableBottom + (maxNeg / totalSpan) * usableHeight
        : usableBottom + 4;
    const pxPerUnit = totalSpan > 0 ? usableHeight / totalSpan : 0;

    // Subtle horizontal guide lines
    if (maxPos > 0) {
      [0.5, 1].forEach((ratio) => {
        const gy = zeroY + (maxPos * ratio) * pxPerUnit;
        cmpPage.drawLine({
          start: { x: plotLeft, y: gy },
          end: { x: plotRight, y: gy },
          thickness: 0.4,
          color: rgb(0.9, 0.92, 0.95),
        });
      });
    }
    if (maxNeg > 0) {
      const gy = zeroY - maxNeg * pxPerUnit;
      cmpPage.drawLine({
        start: { x: plotLeft, y: gy },
        end: { x: plotRight, y: gy },
        thickness: 0.4,
        color: rgb(0.93, 0.89, 0.9),
      });
    }

    // Zero baseline
    cmpPage.drawLine({
      start: { x: plotLeft, y: zeroY },
      end: { x: plotRight, y: zeroY },
      thickness: 0.9,
      color: rgb(0.55, 0.6, 0.68),
    });

    // Draw grouped bars
    const groupWidth = plotWidth / chartMetrics.length;
    const barWidth = Math.min(62, groupWidth * 0.24);
    const barGap = 12;

    chartMetrics.forEach((m, idx) => {
      const centerX = plotLeft + groupWidth * (idx + 0.5);
      const prevBarX = centerX - barGap / 2 - barWidth;
      const baseBarX = centerX + barGap / 2;

      const drawSingleBar = (x: number, val: number, isBase: boolean) => {
        const absH = totalSpan > 0 ? Math.abs(val) * pxPerUnit : 0;
        const barColorArr =
          val < 0
            ? isBase
              ? m.baseNegColor || m.baseColor
              : m.prevNegColor || m.prevColor
            : isBase
              ? m.baseColor
              : m.prevColor;
        const barColor = rgb(barColorArr[0], barColorArr[1], barColorArr[2]);

        if (absH >= 1) {
          const rectY = val >= 0 ? zeroY : zeroY - absH;
          cmpPage.drawRectangle({
            x,
            y: rectY,
            width: barWidth,
            height: absH,
            color: barColor,
          });
        } else {
          cmpPage.drawLine({
            start: { x, y: zeroY },
            end: { x: x + barWidth, y: zeroY },
            thickness: 1.5,
            color: barColor,
          });
        }

        const amtText = formatCurrency(val);
        const amtSize = amtText.length > 13 ? 7 : 7.8;
        const labelY = val >= 0 ? zeroY + absH + 4 : zeroY - absH - 10;
        drawText(
          cmpPage,
          amtText,
          x + barWidth / 2,
          labelY,
          amtSize,
          isBase
            ? val < 0
              ? rgb(0.75, 0.12, 0.18)
              : rgb(0.12, 0.16, 0.24)
            : rgb(0.45, 0.5, 0.58),
          'center'
        );
      };

      drawSingleBar(prevBarX, m.prevValue, false);
      drawSingleBar(baseBarX, m.baseValue, true);

      // Metric title + compact delta beneath the group
      drawText(cmpPage, m.label, centerX, chartBoxBottom + 20, 9.5, rgb(0.15, 0.2, 0.28), 'center');
      const diff = m.baseValue - m.prevValue;
      const isExpenseMetric = m.label === '지출';
      const isPositiveGood = isExpenseMetric ? diff < 0 : diff > 0;
      const isNegativeBad = isExpenseMetric ? diff > 0 : diff < 0;
      const diffText =
        diff === 0 && m.prevValue === 0
          ? '변동 없음'
          : `${diff > 0 ? '+' : diff < 0 ? '-' : ''}${formatCurrency(Math.abs(diff))} (${formatCompactDeltaBadge(m.baseValue, m.prevValue)})`;
      drawText(
        cmpPage,
        diffText,
        centerX,
        chartBoxBottom + 9,
        7,
        isPositiveGood
          ? rgb(0.06, 0.52, 0.3)
          : isNegativeBad
            ? rgb(0.78, 0.15, 0.22)
            : rgb(0.5, 0.55, 0.62),
        'center'
      );
    });

    cmpY = chartBoxBottom - 14;

    // Bottom Cards: Category shares (Income / Expense — only checked types)
    const categorySections: {
      title: string;
      accent: [number, number, number];
      barTint: [number, number, number];
      baseTotal: number;
      prevTotal: number;
      rows: CategoryComparisonRow[];
    }[] = [];

    if (summary.hasIncome) {
      categorySections.push({
        title: '카테고리별 수입 비중',
        accent: [0.14, 0.42, 0.88],
        barTint: [0.85, 0.91, 0.99],
        baseTotal: baseAgg.incomeTotal,
        prevTotal: prevAgg.incomeTotal,
        rows: buildCategoryComparisonRows(baseAgg.incomeByCategory, prevAgg.incomeByCategory, 6),
      });
    }
    if (summary.hasExpense) {
      categorySections.push({
        title: '카테고리별 지출 비중',
        accent: [0.86, 0.2, 0.28],
        barTint: [0.99, 0.88, 0.9],
        baseTotal: baseAgg.expenseTotal,
        prevTotal: prevAgg.expenseTotal,
        rows: buildCategoryComparisonRows(baseAgg.expenseByCategory, prevAgg.expenseByCategory, 6),
      });
    }

    const CAT_GAP = 14;
    const catBoxWidth =
      (CONTENT_WIDTH - CAT_GAP * (categorySections.length - 1)) / categorySections.length;
    const catBoxBottom = MARGIN_BOTTOM + 20;
    const catBoxHeight = cmpY - catBoxBottom;

    categorySections.forEach((sec, sIdx) => {
      const boxX = MARGIN_X + sIdx * (catBoxWidth + CAT_GAP);
      const isSingle = categorySections.length === 1;

      cmpPage.drawRectangle({
        x: boxX,
        y: catBoxBottom,
        width: catBoxWidth,
        height: catBoxHeight,
        color: rgb(1, 1, 1),
        borderColor: rgb(0.84, 0.87, 0.91),
        borderWidth: 0.75,
      });

      // Accent top strip
      cmpPage.drawRectangle({
        x: boxX,
        y: cmpY - 26,
        width: catBoxWidth,
        height: 26,
        color: rgb(0.97, 0.98, 0.995),
        borderColor: rgb(0.84, 0.87, 0.91),
        borderWidth: 0.5,
      });
      cmpPage.drawRectangle({
        x: boxX + 10,
        y: cmpY - 16,
        width: 4,
        height: 9,
        color: rgb(sec.accent[0], sec.accent[1], sec.accent[2]),
      });
      drawText(cmpPage, sec.title, boxX + 19, cmpY - 15.5, 9.5, rgb(0.12, 0.16, 0.24));
      drawText(
        cmpPage,
        `${baseMonth.month}월 ${formatCurrency(sec.baseTotal)}  /  ${prevMonth.month}월 ${formatCurrency(sec.prevTotal)}`,
        boxX + catBoxWidth - 10,
        cmpY - 15,
        7,
        rgb(0.45, 0.5, 0.58),
        'right'
      );

      // Column widths proportional to box width
      const colCatW = isSingle ? catBoxWidth * 0.28 : catBoxWidth * 0.27;
      const colBaseW = isSingle ? catBoxWidth * 0.18 : catBoxWidth * 0.185;
      const colShareW = isSingle ? catBoxWidth * 0.1 : catBoxWidth * 0.11;
      const colPrevW = isSingle ? catBoxWidth * 0.18 : catBoxWidth * 0.185;
      const colDiffW = catBoxWidth - colCatW - colBaseW - colShareW - colPrevW;

      const tHeaderY = cmpY - 26;
      const tHeaderH = 20;
      cmpPage.drawRectangle({
        x: boxX,
        y: tHeaderY - tHeaderH,
        width: catBoxWidth,
        height: tHeaderH,
        color: rgb(0.935, 0.95, 0.97),
        borderColor: rgb(0.84, 0.87, 0.91),
        borderWidth: 0.5,
      });

      let hx = boxX;
      drawText(cmpPage, '카테고리', hx + 8, tHeaderY - 13, 7.5, rgb(0.28, 0.33, 0.4));
      hx += colCatW;
      drawText(cmpPage, '기준월', hx + colBaseW - 6, tHeaderY - 13, 7.5, rgb(0.28, 0.33, 0.4), 'right');
      hx += colBaseW;
      drawText(cmpPage, '비중', hx + colShareW / 2, tHeaderY - 13, 7.5, rgb(0.28, 0.33, 0.4), 'center');
      hx += colShareW;
      drawText(cmpPage, '전월', hx + colPrevW - 6, tHeaderY - 13, 7.5, rgb(0.28, 0.33, 0.4), 'right');
      hx += colPrevW;
      drawText(cmpPage, '증감', hx + colDiffW - 8, tHeaderY - 13, 7.5, rgb(0.28, 0.33, 0.4), 'right');

      const bodyTop = tHeaderY - tHeaderH;
      const totalRowH = 22;
      const availableBodyH = bodyTop - (catBoxBottom + totalRowH);

      if (sec.rows.length === 0) {
        drawText(
          cmpPage,
          '비교할 내역이 없습니다.',
          boxX + catBoxWidth / 2,
          catBoxBottom + totalRowH + availableBodyH / 2 - 4,
          8.5,
          rgb(0.55, 0.6, 0.66),
          'center'
        );
      } else {
        const rowH = Math.min(26, Math.max(20, availableBodyH / sec.rows.length));
        sec.rows.forEach((row, rIdx) => {
          const rowTop = bodyTop - rIdx * rowH;
          const rowY = rowTop - rowH;

          if (rIdx % 2 === 1) {
            cmpPage.drawRectangle({
              x: boxX + 0.5,
              y: rowY,
              width: catBoxWidth - 1,
              height: rowH,
              color: rgb(0.985, 0.99, 0.996),
            });
          }
          cmpPage.drawLine({
            start: { x: boxX, y: rowY },
            end: { x: boxX + catBoxWidth, y: rowY },
            thickness: 0.4,
            color: rgb(0.9, 0.92, 0.95),
          });

          const textY = rowY + rowH / 2 - 1.5;
          let rx = boxX;

          // Category + subtle share bar
          const catText = wrapText(row.category, colCatW - 14, font, 7.5, 1)[0];
          const isPrevOnly = row.baseAmount === 0 && row.prevAmount > 0;
          drawText(
            cmpPage,
            catText,
            rx + 8,
            textY + 2,
            7.5,
            isPrevOnly ? rgb(0.5, 0.55, 0.62) : rgb(0.15, 0.2, 0.28)
          );
          const barMaxW = colCatW - 16;
          cmpPage.drawRectangle({
            x: rx + 8,
            y: rowY + 3.5,
            width: barMaxW,
            height: 2.5,
            color: rgb(0.93, 0.94, 0.96),
          });
          if (row.sharePct > 0) {
            cmpPage.drawRectangle({
              x: rx + 8,
              y: rowY + 3.5,
              width: Math.max(1.5, (barMaxW * Math.min(100, row.sharePct)) / 100),
              height: 2.5,
              color: rgb(sec.accent[0], sec.accent[1], sec.accent[2]),
            });
          }
          rx += colCatW;

          // Base month amount
          drawText(
            cmpPage,
            formatCurrency(row.baseAmount),
            rx + colBaseW - 6,
            textY,
            7.3,
            isPrevOnly ? rgb(0.55, 0.6, 0.66) : rgb(0.12, 0.16, 0.24),
            'right'
          );
          rx += colBaseW;

          // Share %
          drawText(
            cmpPage,
            sec.baseTotal > 0 ? `${row.sharePct.toFixed(1)}%` : '-',
            rx + colShareW / 2,
            textY,
            7.2,
            rgb(sec.accent[0], sec.accent[1], sec.accent[2]),
            'center'
          );
          rx += colShareW;

          // Prev month amount
          drawText(
            cmpPage,
            formatCurrency(row.prevAmount),
            rx + colPrevW - 6,
            textY,
            7.3,
            rgb(0.45, 0.5, 0.58),
            'right'
          );
          rx += colPrevW;

          // Delta
          const diff = row.baseAmount - row.prevAmount;
          const deltaRaw = formatSignedDelta(diff, row.prevAmount);
          const deltaText = wrapText(deltaRaw, colDiffW - 10, font, 6.7, 1)[0];
          drawText(
            cmpPage,
            deltaText,
            rx + colDiffW - 8,
            textY,
            6.7,
            diff > 0
              ? rgb(0.06, 0.5, 0.3)
              : diff < 0
                ? rgb(0.78, 0.15, 0.22)
                : rgb(0.52, 0.56, 0.62),
            'right'
          );
        });
      }

      // Total row pinned to bottom of card
      cmpPage.drawRectangle({
        x: boxX,
        y: catBoxBottom,
        width: catBoxWidth,
        height: totalRowH,
        color: rgb(sec.barTint[0], sec.barTint[1], sec.barTint[2]),
        borderColor: rgb(0.84, 0.87, 0.91),
        borderWidth: 0.5,
      });

      const totY = catBoxBottom + 7;
      let tx = boxX;
      drawText(cmpPage, '합계', tx + 8, totY, 8, rgb(0.12, 0.16, 0.24));
      tx += colCatW;
      drawText(cmpPage, formatCurrency(sec.baseTotal), tx + colBaseW - 6, totY, 7.5, rgb(0.12, 0.16, 0.24), 'right');
      tx += colBaseW;
      drawText(cmpPage, sec.baseTotal > 0 ? '100.0%' : '-', tx + colShareW / 2, totY, 7.2, rgb(0.25, 0.3, 0.38), 'center');
      tx += colShareW;
      drawText(cmpPage, formatCurrency(sec.prevTotal), tx + colPrevW - 6, totY, 7.5, rgb(0.35, 0.4, 0.48), 'right');
      tx += colPrevW;
      const totDiff = sec.baseTotal - sec.prevTotal;
      const totDelta = wrapText(formatSignedDelta(totDiff, sec.prevTotal), colDiffW - 10, font, 6.8, 1)[0];
      drawText(
        cmpPage,
        totDelta,
        tx + colDiffW - 8,
        totY,
        6.8,
        totDiff > 0
          ? rgb(0.06, 0.5, 0.3)
          : totDiff < 0
            ? rgb(0.78, 0.15, 0.22)
            : rgb(0.45, 0.5, 0.58),
        'right'
      );
    });
  }

  // 5. Footers on all pages (officeName / 페이지 번호 / 출력일)
  const allPages = pdfDoc.getPages();
  const totalPages = allPages.length;
  allPages.forEach((pg, pIdx) => {
    const footerY = MARGIN_BOTTOM - 14;

    pg.drawLine({
      start: { x: MARGIN_X, y: footerY + 12 },
      end: { x: PAGE_WIDTH - MARGIN_X, y: footerY + 12 },
      thickness: 0.5,
      color: rgb(0.85, 0.88, 0.92),
    });

    drawText(pg, officeName, MARGIN_X, footerY, 8, rgb(0.4, 0.45, 0.52));
    drawText(pg, `페이지 ${pIdx + 1} / ${totalPages}`, PAGE_WIDTH / 2, footerY, 8, rgb(0.4, 0.45, 0.52), 'center');
    drawText(pg, `출력일시: ${printDateStr}`, PAGE_WIDTH - MARGIN_X, footerY, 8, rgb(0.4, 0.45, 0.52), 'right');
  });

  // Save and download
  const pdfBytes = await pdfDoc.save();
  const blob = new Blob([pdfBytes.buffer.slice(pdfBytes.byteOffset, pdfBytes.byteOffset + pdfBytes.byteLength) as ArrayBuffer], {
    type: 'application/pdf',
  });

  const filename = getFinanceExportFilename(startDate, endDate, 'pdf');
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Export Settlement Report as .xlsx Excel file with Executive Summary, Detail sheet,
 * and Employee Settlement sheet (when option is ON).
 */
export async function exportSettlementToExcel({
  items,
  selectedTypes,
  startDate,
  endDate,
  includeEmployeeSettlement = false,
  employeeSettlementSummary,
  companyName,
}: {
  items: UnifiedFinanceExportItem[];
  selectedTypes: ('income' | 'expense' | 'receivable')[];
  startDate?: string;
  endDate?: string;
  includeEmployeeSettlement?: boolean;
  employeeSettlementSummary?: EmployeeSettlementSummary;
  companyName?: string;
}): Promise<void> {
  const summary = buildFinanceExportSummary(items, selectedTypes);
  const officeName = resolveOfficeName(companyName);
  const wb = XLSX.utils.book_new();

  // -------------------------------------------------------------
  // Sheet 1: 요약
  // -------------------------------------------------------------
  const summaryRows: any[][] = [
    ['정산현황 요약 보고서', '', '', ''],
    ['조회기간', `${startDate || '전체'} ~ ${endDate || '전체'}`, '선택된 유형', summary.selectedTypesLabel],
    ['출력일시', new Date().toLocaleString('ko-KR'), '작성기관', officeName],
    [],
    ['[ 주요 재무 지표 요약 ]', '', '', ''],
    ['구분', '금액(원)', '건수', '비고 / 산출기준'],
  ];

  if (summary.hasIncome) {
    summaryRows.push(['총 수입', summary.totalIncome, `${summary.incomeCount}건`, '실제 수입 거래 합계']);
  } else {
    summaryRows.push(['총 수입', '-', '-', '미선택']);
  }

  if (summary.hasExpense) {
    summaryRows.push(['총 지출', summary.totalExpense, `${summary.expenseCount}건`, '실제 지출 거래 합계']);
  } else {
    summaryRows.push(['총 지출', '-', '-', '미선택']);
  }

  if (summary.showNetProfit && summary.netProfit !== null) {
    summaryRows.push(['순이익 (수입-지출)', summary.netProfit, '-', summary.netProfit >= 0 ? '흑자 정산 (수입 - 지출)' : '적자 정산 (수입 - 지출)']);
  } else {
    summaryRows.push(['순이익 (수입-지출)', '-', '-', '수입·지출 동시 선택 시 산출']);
  }

  if (summary.hasReceivable) {
    summaryRows.push(['총 미수금 (별도)', summary.totalReceivable, `${summary.receivableCount}건`, '미수금 관리 잔액 (순이익 별도 산정)']);
  } else {
    summaryRows.push(['총 미수금 (별도)', '-', '-', '미선택']);
  }

  summaryRows.push([], ['통합 상세내역 표시 건수', '', `${summary.totalCount}건`, '현재 필터링 및 검색된 전체 내역']);

  const wsSummary = XLSX.utils.aoa_to_sheet(summaryRows);
  wsSummary['!cols'] = [{ wch: 24 }, { wch: 20 }, { wch: 14 }, { wch: 36 }];

  wsSummary['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 3 } },
    { s: { r: 4, c: 0 }, e: { r: 4, c: 3 } },
  ];

  const summaryRange = XLSX.utils.decode_range(wsSummary['!ref'] || 'A1:D12');
  for (let R = 6; R <= 10; ++R) {
    const cellRef = XLSX.utils.encode_cell({ r: R, c: 1 });
    const cell = wsSummary[cellRef];
    if (cell && typeof cell.v === 'number') {
      cell.t = 'n';
      cell.z = '#,##0"원"';
    }
  }

  XLSX.utils.book_append_sheet(wb, wsSummary, '요약');

  // -------------------------------------------------------------
  // Sheet 2: 통합 상세내역
  // -------------------------------------------------------------
  const detailHeaders = ['날짜', '구분', '고객/업무명', '항목', '금액', '상태', '입금/지급일', '메모'];
  const detailRows: any[][] = [detailHeaders];

  items.forEach((item) => {
    detailRows.push([
      item.date || '-',
      item.displayTypeLabel || '-',
      item.customerOrTaskName || '-',
      item.itemLabel || '-',
      Number(item.amount) || 0,
      item.status || '-',
      item.depositOrPaymentDate || '-',
      item.memo || '-',
    ]);
  });

  const wsDetails = XLSX.utils.aoa_to_sheet(detailRows);

  wsDetails['!cols'] = [
    { wch: 14 },
    { wch: 10 },
    { wch: 28 },
    { wch: 22 },
    { wch: 18 },
    { wch: 12 },
    { wch: 18 },
    { wch: 38 },
  ];

  const detailRange = XLSX.utils.decode_range(wsDetails['!ref'] || 'A1:H1');
  for (let R = 1; R <= detailRange.e.r; ++R) {
    const cellRef = XLSX.utils.encode_cell({ r: R, c: 4 });
    const cell = wsDetails[cellRef];
    if (cell && typeof cell.v === 'number') {
      cell.t = 'n';
      cell.z = '#,##0"원"';
    }
  }

  wsDetails['!autofilter'] = {
    ref: XLSX.utils.encode_range({
      s: { r: 0, c: 0 },
      e: { r: Math.max(detailRows.length - 1, 0), c: 7 },
    }),
  };
  wsDetails['!freeze'] = { xSplit: 0, ySplit: 1 };

  XLSX.utils.book_append_sheet(wb, wsDetails, '통합 상세내역');

  // -------------------------------------------------------------
  // Sheet 3: 사원별 정산 (When Option is ON)
  // -------------------------------------------------------------
  if (includeEmployeeSettlement && employeeSettlementSummary && employeeSettlementSummary.employees.length > 0) {
    const empRows: any[][] = [
      ['사원별 정산내역 보고서', '', '', '', '', '', ''],
      ['조회기간', `${startDate || '전체'} ~ ${endDate || '전체'}`, '당기 순이익', employeeSettlementSummary.netProfitUsed, '배분율 합계', `${employeeSettlementSummary.totalDistributionRate}%`, ''],
      [
        employeeSettlementSummary.isRateValid
          ? '산출기준: 기본 정산액 = 당기 순이익 × 배분율 | 최종 정산액 = 기본 정산액 + 개인지출 환급액'
          : `[경고] 사원 배분율 합계가 100%가 아닙니다 (${employeeSettlementSummary.totalDistributionRate}%). 관리자 설정을 확인하세요.`,
        '',
        '',
        '',
        '',
        '',
        '',
      ],
      [],
      ['사원명', '배분율', '기본 정산액(원)', '개인지출 환급액(원)', '최종 정산액(원)', '은행명', '계좌번호'],
    ];

    employeeSettlementSummary.employees.forEach((emp) => {
      empRows.push([
        emp.name,
        emp.distributionRate / 100, // as percentage decimal for Excel
        emp.baseSettlementAmount,
        emp.personalExpenseAmount,
        emp.finalSettlementAmount,
        emp.bankName,
        emp.accountNumber,
      ]);
    });

    // Summary row
    empRows.push([
      '합계',
      employeeSettlementSummary.totalDistributionRate / 100,
      employeeSettlementSummary.totalBaseSettlement,
      employeeSettlementSummary.totalPersonalExpense,
      employeeSettlementSummary.totalFinalSettlement,
      '-',
      '-',
    ]);

    const wsEmp = XLSX.utils.aoa_to_sheet(empRows);
    wsEmp['!cols'] = [
      { wch: 16 }, // 사원명
      { wch: 12 }, // 배분율
      { wch: 18 }, // 기본 정산액
      { wch: 18 }, // 개인지출 환급액
      { wch: 20 }, // 최종 정산액
      { wch: 16 }, // 은행명
      { wch: 28 }, // 계좌번호
    ];

    wsEmp['!merges'] = [
      { s: { r: 0, c: 0 }, e: { r: 0, c: 6 } },
      { s: { r: 2, c: 0 }, e: { r: 2, c: 6 } },
    ];

    const empRange = XLSX.utils.decode_range(wsEmp['!ref'] || 'A1:G10');
    // Format netProfitUsed in row 2
    const netProfitCell = wsEmp[XLSX.utils.encode_cell({ r: 1, c: 3 })];
    if (netProfitCell && typeof netProfitCell.v === 'number') {
      netProfitCell.t = 'n';
      netProfitCell.z = '#,##0"원"';
    }

    // Format data rows starting from row 5 (0-indexed: row 4 is header, row 5 is first data row)
    for (let R = 5; R <= empRange.e.r; ++R) {
      // Percentage col (B / index 1)
      const pctCell = wsEmp[XLSX.utils.encode_cell({ r: R, c: 1 })];
      if (pctCell && typeof pctCell.v === 'number') {
        pctCell.t = 'n';
        pctCell.z = '0.0%';
      }

      // Currency cols (C, D, E / indexes 2, 3, 4)
      [2, 3, 4].forEach((colIdx) => {
        const cCell = wsEmp[XLSX.utils.encode_cell({ r: R, c: colIdx })];
        if (cCell && typeof cCell.v === 'number') {
          cCell.t = 'n';
          cCell.z = '#,##0"원"';
        }
      });
    }

    wsEmp['!freeze'] = { xSplit: 0, ySplit: 5 };
    XLSX.utils.book_append_sheet(wb, wsEmp, '사원별 정산');
  }

  // File write
  const filename = getFinanceExportFilename(startDate, endDate, 'xlsx');
  XLSX.writeFile(wb, filename);
}
