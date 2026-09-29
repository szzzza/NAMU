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
    const date = (tx.date || '').trim();
    if (!date) continue;

    if (monthStr) {
      if (!date.startsWith(monthStr)) continue;
    } else {
      if (startDate && date < startDate) continue;
      if (endDate && date > endDate) continue;
    }

    const amt = Number(tx.amount || 0);
    if (tx.type === 'income') {
      totalIncome += amt;
    } else if (tx.type === 'expense') {
      totalExpense += amt;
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
