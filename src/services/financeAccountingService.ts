import { FinancialTransaction } from '../types/finance';

export interface CanonicalFinanceSummary {
  totalIncome: number;
  totalExpense: number;
  netProfit: number;
  profitMargin: string;
}

/**
 * Single Source of Truth for financial transaction income/expense/net-profit calculation.
 * Shared by Dashboard, FinanceManagement, and reports.
 */
export function calculateCanonicalFinanceSummary(
  transactions: FinancialTransaction[],
  options: {
    startDate?: string;
    endDate?: string;
    monthStr?: string;
  }
): CanonicalFinanceSummary {
  const { startDate, endDate, monthStr } = options;

  let totalIncome = 0;
  let totalExpense = 0;

  for (const tx of transactions) {
    if (tx.isDeleted) continue;
    const status = (tx.status as string) || '';
    if (
      status === 'CANCELLED' ||
      status === 'cancelled' ||
      status === '취소' ||
      status === 'CANCEL' ||
      (tx as any).isActive === false
    ) {
      continue;
    }
    const date = (tx.date || '').trim();
    if (!date) continue;

    if (monthStr) {
      if (!date.startsWith(monthStr)) continue;
    } else {
      if (startDate && date < startDate) continue;
      if (endDate && date > endDate) continue;
    }

    const amt = Math.abs(Number(tx.amount || 0));
    const isRefund =
      (tx as any).type === 'refund' ||
      (tx as any).incomeType === '환불/매출조정' ||
      (tx as any).expenseType === '환불/매출조정' ||
      tx.category?.includes('환불') ||
      tx.category?.includes('매출조정') ||
      tx.memo?.includes('환불') ||
      tx.memo?.includes('매출조정');

    if (isRefund || tx.type === 'expense') {
      totalExpense += amt;
    } else if (tx.type === 'income') {
      totalIncome += amt;
    }
  }

  const netProfit = totalIncome - totalExpense;
  const profitMargin = totalIncome > 0 ? ((netProfit / totalIncome) * 100).toFixed(1) : '0';

  return {
    totalIncome,
    totalExpense,
    netProfit,
    profitMargin
  };
}
