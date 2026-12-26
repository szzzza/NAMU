import { Customer, Task, UserProfile } from '../types';
import { isDateInMonth } from '../lib/utils';
import { calculateCanonicalFinanceSummary } from '../services/financeAccountingService';
import {
  calculateEmployeeSettlementAmounts,
  isExpenseAttributedToEmployee,
} from '../services/expensePayerService';
import {
  DEFAULT_TASK_STATUSES,
  FullStatusConfig,
  TaskStatusItem,
  getStageType,
  isTaskActive,
  isTaskCompleted,
  isTaskConsultation,
  normalizeTaskStatus,
} from './taskStatusRules';
import { getTaskContentLabel } from './taskContentUtils';
import { getTestAccountUids, isTestRecord } from './testAccount';
import { getMenuScope, RolePermissionsMap } from './menuPermissionUtils';

export interface DashboardCardSummaryInput {
  customers: Customer[];
  tasks: Task[];
  jobSeekers: any[];
  dbTransactions: any[];
  users: UserProfile[];
  allUsers?: UserProfile[];
  profile: UserProfile;
  selectedMonth: string; // YYYY-MM
  taskStatuses?: TaskStatusItem[];
  statusConfig?: FullStatusConfig | null;
  rolePermissionsMap?: RolePermissionsMap | null;
}

/**
 * UI-independent, JSON-serializable dashboard card summary payload.
 * Designed so the same function can later run on the server and return this exact shape.
 */
export interface DashboardCardSummary {
  selectedMonth: string;
  previousMonth: string;
  totalCustomers: number;
  monthlyCustomers: number;
  lastMonthCustomers: number;
  activeTasks: number;
  lastMonthActiveTasks: number;
  completedTasks: number;
  lastMonthCompletedTasks: number;
  revenue: number;
  lastMonthRevenue: number;
  monthlyExpense: number;
  lastMonthExpense: number;
  myMonthlyExpense: number;
  netProfit: number;
  baseSettlementAmount: number;
  finalSettlementAmount: number;
  expectedSalary: number;
}

export function getPreviousMonthStr(selectedMonth: string): string {
  const [yearStr, monthStr] = selectedMonth.split('-');
  const year = parseInt(yearStr, 10);
  const month = parseInt(monthStr, 10);
  let lastMonthVal = month - 1;
  let lastYearVal = year;
  if (lastMonthVal === 0) {
    lastMonthVal = 12;
    lastYearVal -= 1;
  }
  return `${lastYearVal}-${String(lastMonthVal).padStart(2, '0')}`;
}

export function buildCombinedDashboardFinanceTransactions(params: {
  dbTransactions: any[];
  tasks: Task[];
  jobSeekers: any[];
  testAccountUids: Set<string>;
}): any[] {
  const { dbTransactions, tasks, jobSeekers, testAccountUids } = params;
  const result: any[] = [];
  const existingSourceFeeIds = new Set<string>();
  const existingFeeSignatures = new Set<string>();

  // 1. Process dbTransactions (excluding test account records)
  (dbTransactions || []).forEach((tx) => {
    if (isTestRecord(tx as any, testAccountUids)) return;
    const status = (tx.status as string) || '';
    if (
      tx.isDeleted ||
      status === 'CANCELLED' ||
      status === 'cancelled' ||
      status === '취소' ||
      status === 'CANCEL' ||
      tx.isActive === false
    ) {
      return;
    }

    const dateStr = tx.date ? String(tx.date).trim().replace(/\./g, '-') : '';
    const normTx = { ...tx, date: dateStr };
    result.push(normTx);

    if (tx.sourceFeeId) {
      existingSourceFeeIds.add(tx.sourceFeeId);
    }
    const custName = tx.customerName || tx.customerNameKor || '';
    if (custName && dateStr && tx.amount) {
      const sig = `${custName.trim()}_${dateStr}_${tx.amount}_${(tx.category || '').trim()}`;
      existingFeeSignatures.add(sig);
    }
  });

  const normalizeDateStr = (dStr?: string): string => {
    if (!dStr) return '';
    return String(dStr).trim().replace(/\./g, '-');
  };

  // 2. Tasks itemized fees (excluding test account tasks)
  if (Array.isArray(tasks)) {
    tasks.forEach((t) => {
      if (t.isDeleted || isTestRecord(t as any, testAccountUids)) return;
      if (Array.isArray(t.itemizedFees)) {
        t.itemizedFees.forEach((it: any, idx: number) => {
          const feeId = it.id || `task_${t.id}_item_${idx}`;
          if (existingSourceFeeIds.has(feeId)) return;

          const dateStr = normalizeDateStr(
            it.date || it.depositDate || it.dueDate || t.contractDate || t.receptionDate
          );
          if (!dateStr) return;

          const labelStr = String(it.label || '').trim();
          const labelUpper = labelStr.toUpperCase();
          const typeUpper = String(it.feeType || '').toUpperCase();

          const isExp =
            it.isExpense === true ||
            typeUpper === 'EXPENSE' ||
            labelUpper.includes('지출') ||
            labelUpper.includes('정산') ||
            labelUpper.includes('글로벌링크');

          const isRef =
            it.isRefund === true ||
            labelUpper.includes('환불') ||
            labelUpper.includes('매출조정');

          const isRec =
            typeUpper === 'RECEIVABLE' ||
            it.isReceivable === true ||
            labelUpper.includes('미수금');

          if (isRec) return;

          const custName =
            t.customerNameKor && t.customerNameKor.trim()
              ? t.customerNameKor.trim()
              : t.customerName || '';
          const amt = Number(it.amount) || 0;
          const category = isRef
            ? '환불/매출조정'
            : isExp
              ? it.label || '정산 지출'
              : it.label || '수임료';
          const sig = `${custName}_${dateStr}_${amt}_${category}`;

          if (existingFeeSignatures.has(sig)) return;

          existingSourceFeeIds.add(feeId);
          if (it.id) existingSourceFeeIds.add(it.id);
          existingFeeSignatures.add(sig);

          result.push({
            id: `virtual_task_${t.id}_${feeId}`,
            type: isExp || isRef ? 'expense' : 'income',
            category,
            amount: amt,
            date: dateStr,
            paymentMethod: 'bank_transfer',
            memo: `[${t.serialNumber || '업무'}] ${it.label || ''} ${it.memo || ''}`.trim(),
            status: 'completed',
            taskId: t.id,
            jobSeekerId: t.jobSeekerId || null,
            taskSerialNumber: t.serialNumber || '',
            taskContent: getTaskContentLabel(t.taskContent, t.customTaskContent),
            customerId: t.customerId || '',
            customerName: custName,
            customerNameKor: t.customerNameKor || '',
            bankAccount: (it.bankAccount || it.payer || '').trim(),
            expensePayerType: it.expensePayerType || undefined,
            expensePayerId: it.expensePayerId || undefined,
            expensePayerName: it.expensePayerName || undefined,
            assignedStaffName: t.assignedStaffName || '',
            sourceFeeId: feeId,
          });
        });
      }
    });
  }

  // 3. JobSeekers itemized fees (excluding test account job seekers)
  if (Array.isArray(jobSeekers)) {
    jobSeekers.forEach((s) => {
      if (s.isDeleted || isTestRecord(s as any, testAccountUids)) return;
      if (Array.isArray(s.itemizedFees)) {
        s.itemizedFees.forEach((it: any, idx: number) => {
          const feeId = it.id || `seeker_${s.id}_item_${idx}`;
          if (existingSourceFeeIds.has(feeId)) return;

          const dateStr = normalizeDateStr(
            it.date || it.depositDate || it.dueDate || s.registrationDate
          );
          if (!dateStr) return;

          const labelStr = String(it.label || '').trim();
          const labelUpper = labelStr.toUpperCase();
          const typeUpper = String(it.feeType || '').toUpperCase();

          const isExp =
            it.isExpense === true ||
            typeUpper === 'EXPENSE' ||
            labelUpper.includes('지출') ||
            labelUpper.includes('정산') ||
            labelUpper.includes('글로벌링크');

          const isRef =
            it.isRefund === true ||
            labelUpper.includes('환불') ||
            labelUpper.includes('매출조정');

          const isRec =
            typeUpper === 'RECEIVABLE' ||
            it.isReceivable === true ||
            labelUpper.includes('미수금');

          if (isRec) return;

          const seekerName =
            s.nameKor && s.nameKor.trim() ? s.nameKor.trim() : s.name || s.customerName || '';
          const amt = Number(it.amount) || 0;
          const category = isRef
            ? '환불/매출조정'
            : isExp
              ? it.label || '정산 지출'
              : it.label || '수임료';
          const sig = `${seekerName}_${dateStr}_${amt}_${category}`;

          if (existingFeeSignatures.has(sig)) return;

          existingSourceFeeIds.add(feeId);
          if (it.id) existingSourceFeeIds.add(it.id);
          existingFeeSignatures.add(sig);

          result.push({
            id: `virtual_seeker_${s.id}_${feeId}`,
            type: isExp || isRef ? 'expense' : 'income',
            category,
            amount: amt,
            date: dateStr,
            paymentMethod: 'bank_transfer',
            memo: `[구직자 ${s.serialNumber || ''}] ${it.label || ''} ${it.memo || ''}`.trim(),
            status: 'completed',
            jobSeekerId: s.id,
            taskId: s.taskId || null,
            customerId: s.customerId || '',
            customerName: seekerName,
            customerNameKor: s.nameKor || '',
            bankAccount: (it.bankAccount || it.payer || '').trim(),
            expensePayerType: it.expensePayerType || undefined,
            expensePayerId: it.expensePayerId || undefined,
            expensePayerName: it.expensePayerName || undefined,
            assignedStaffName: s.assignedStaffName || s.assignedStaff || '',
            sourceFeeId: feeId,
          });
        });
      }
    });
  }

  return result;
}

/**
 * Single pure, runtime-agnostic function that calculates every Dashboard summary card value.
 * Contains no React, DOM, or Firebase SDK dependencies so it can be moved directly into a
 * server-side summary endpoint without changing calculation logic or UI consumers.
 */
export function calculateDashboardCardSummary(
  input: DashboardCardSummaryInput
): DashboardCardSummary {
  const {
    customers,
    tasks,
    jobSeekers,
    dbTransactions,
    users,
    allUsers,
    profile,
    selectedMonth,
    taskStatuses,
    statusConfig = null,
    rolePermissionsMap = null,
  } = input;

  const previousMonth = getPreviousMonthStr(selectedMonth);
  const testAccountUids = getTestAccountUids(allUsers ?? users ?? []);

  const nonTestCustomers = (customers || []).filter((c) => !isTestRecord(c as any, testAccountUids));
  const nonTestTasks = (tasks || []).filter((t) => !isTestRecord(t as any, testAccountUids));
  const nonTestJobSeekers = (jobSeekers || []).filter((s) => !isTestRecord(s as any, testAccountUids));

  // 1. Customer card stats (respects customer-list scope)
  const customersViewMode = getMenuScope(profile, 'customer-list', { rolePermissionsMap });
  let viewableCustomers = nonTestCustomers;
  if (customersViewMode === 'own') {
    const ownCustomerKeys = new Set(
      nonTestTasks
        .filter((t) => t.assignedStaffId === profile.uid)
        .map((t) => `${t.customerName}_${t.customerContact}`)
    );
    viewableCustomers = nonTestCustomers.filter((c) => ownCustomerKeys.has(`${c.name}_${c.contact}`));
  }

  const totalCustomers = viewableCustomers.length;
  const monthlyCustomers = viewableCustomers.filter(
    (c) => c.createdAt && isDateInMonth(c.createdAt, selectedMonth)
  ).length;
  const lastMonthCustomers = viewableCustomers.filter(
    (c) => c.createdAt && isDateInMonth(c.createdAt, previousMonth)
  ).length;

  // 2. Task card stats (respects task-list scope & statusConfig)
  const tasksViewMode = getMenuScope(profile, 'task-list', { rolePermissionsMap });
  const viewableTasks =
    tasksViewMode === 'all'
      ? nonTestTasks
      : nonTestTasks.filter((t) => t.assignedStaffId === profile.uid);
  const currentStatuses =
    taskStatuses && taskStatuses.length > 0
      ? taskStatuses
      : statusConfig?.taskStatuses && statusConfig.taskStatuses.length > 0
        ? statusConfig.taskStatuses
        : DEFAULT_TASK_STATUSES;

  const activeTasks = viewableTasks.filter((t) => {
    if (t.isDeleted) return false;
    const normStatus = normalizeTaskStatus(t.status);
    return !isTaskConsultation(normStatus, currentStatuses) && isTaskActive(normStatus, currentStatuses);
  }).length;

  const lastMonthActiveTasks = viewableTasks.filter((t) => {
    if (t.isDeleted) return false;
    const date = t.contractDate || t.createdAt || '';
    const normStatus = normalizeTaskStatus(t.status);
    return (
      isDateInMonth(date, previousMonth) &&
      !isTaskConsultation(normStatus, currentStatuses) &&
      isTaskActive(normStatus, currentStatuses)
    );
  }).length;

  const getTaskCompletionDate = (t: Task) => t.completedAt || t.contractDate || '';
  const completionRule = statusConfig?.mappings?.find((m) => {
    const stage = getStageType(m.taskStatus || m.statusId, currentStatuses);
    return stage === 'COMPLETED' || m.taskStatus === 'completion' || m.statusId === 'ts_completion';
  });
  const allowedCompletedSeekerStatuses = (completionRule?.seekerStatuses || ['완료(자사)']).map((s) =>
    s.trim().toLowerCase()
  );

  const isTaskAllowedAsCompleted = (t: Task) => {
    if (t.isDeleted) return false;

    if (
      (t.status as string) === '보류' ||
      normalizeTaskStatus(t.status) === ('보류' as any) ||
      (t as any).jobSeekerStatus === '보류' ||
      (t as any).seekerStatus === '보류'
    ) {
      return false;
    }

    const normStatus = normalizeTaskStatus(t.status);
    if (!isTaskCompleted(normStatus, currentStatuses)) return false;

    const linkedSeeker = nonTestJobSeekers.find(
      (s: any) =>
        (t.jobSeekerId && s.id === t.jobSeekerId) ||
        (t.foreignJobSeekerId && s.id === t.foreignJobSeekerId) ||
        (s.taskId && s.taskId === t.id) ||
        (s.taskSerialNumber && s.taskSerialNumber === t.serialNumber) ||
        (t.managementNo && s.managementNo === t.managementNo)
    );

    const rawSeekerStatus = (
      linkedSeeker?.status ||
      (t as any).jobSeekerStatus ||
      (t as any).seekerStatus ||
      ''
    ).trim();
    const normSeekerStatus = rawSeekerStatus.toLowerCase();

    if (normSeekerStatus === '보류') {
      return false;
    }

    if (linkedSeeker || rawSeekerStatus || t.isJobSeeker) {
      if (!normSeekerStatus || !allowedCompletedSeekerStatuses.includes(normSeekerStatus)) {
        return false;
      }
    }

    return true;
  };

  const completedTasks = viewableTasks.filter((t) => {
    if (!isTaskAllowedAsCompleted(t)) return false;
    const compDate = getTaskCompletionDate(t);
    return Boolean(compDate && isDateInMonth(compDate, selectedMonth));
  }).length;

  const lastMonthCompletedTasks = viewableTasks.filter((t) => {
    if (!isTaskAllowedAsCompleted(t)) return false;
    const compDate = getTaskCompletionDate(t);
    return Boolean(compDate && isDateInMonth(compDate, previousMonth));
  }).length;

  // 3. Revenue, expense & settlement card stats
  const combinedFinanceTransactions = buildCombinedDashboardFinanceTransactions({
    dbTransactions: dbTransactions || [],
    tasks: nonTestTasks,
    jobSeekers: nonTestJobSeekers,
    testAccountUids,
  });

  const curSummary = calculateCanonicalFinanceSummary(combinedFinanceTransactions, {
    monthStr: selectedMonth,
  });
  const lastSummary = calculateCanonicalFinanceSummary(combinedFinanceTransactions, {
    monthStr: previousMonth,
  });

  let myMonthlyExpense = 0;
  combinedFinanceTransactions.forEach((data: any) => {
    if (
      data.date &&
      data.date.startsWith(selectedMonth) &&
      profile?.uid &&
      isExpenseAttributedToEmployee(data, profile.uid, users || [], 'TRANSITION_COMPAT')
    ) {
      myMonthlyExpense += Math.abs(Number(data.amount || 0));
    }
  });

  const revenue = curSummary.totalIncome;
  const lastMonthRevenue = lastSummary.totalIncome;
  const monthlyExpense = curSummary.totalExpense;
  const lastMonthExpense = lastSummary.totalExpense;
  const netProfit = revenue - monthlyExpense;

  const distRate = profile?.distributionRate;
  const hasDistribution = typeof distRate === 'number' && !isNaN(distRate) && distRate > 0;
  const settlementCalc = calculateEmployeeSettlementAmounts(
    netProfit,
    hasDistribution ? distRate : 0,
    myMonthlyExpense
  );

  // 4. Expected salary card stat
  const baseSalary = profile.baseSalary || 0;
  const incentiveRate = (profile.incentivePercentage || 0) / 100;
  let incentiveAmount = 0;
  (tasks || []).forEach((t) => {
    if (t.assignedStaffId === profile.uid && !t.isDeleted) {
      let thisMonthPayment = 0;
      const dpAmount = Number(t.downPayment ?? (t as any).downPaymentAmount ?? 0);
      const isDpPaid = t.isDownPaymentPaid || (!t.downPaymentDate && dpAmount > 0 && t.contractDate);
      const dpDate = (t.downPaymentDate || t.contractDate || '').trim();
      if (isDpPaid && (!dpDate || isDateInMonth(dpDate, selectedMonth))) {
        thisMonthPayment += dpAmount;
      }

      const balAmount = Number(t.balance ?? (t as any).balanceAmount ?? 0);
      const balDate = (t.balanceDate || '').trim();
      if (t.isBalancePaid && (!balDate || isDateInMonth(balDate, selectedMonth))) {
        thisMonthPayment += balAmount;
      }

      if (t.itemizedFees) {
        t.itemizedFees.forEach((item) => {
          const itemAny = item as any;
          const itemDate = (itemAny.paidAt || item.date || '').trim();
          if (
            (item.isPaid || itemAny.paidAt || item.date) &&
            (!itemDate || isDateInMonth(itemDate, selectedMonth))
          ) {
            thisMonthPayment += Number(item.amount || 0);
          }
        });
      }
      incentiveAmount += thisMonthPayment * incentiveRate;
    }
  });
  const expectedSalary = baseSalary + incentiveAmount;

  return {
    selectedMonth,
    previousMonth,
    totalCustomers,
    monthlyCustomers,
    lastMonthCustomers,
    activeTasks,
    lastMonthActiveTasks,
    completedTasks,
    lastMonthCompletedTasks,
    revenue,
    lastMonthRevenue,
    monthlyExpense,
    lastMonthExpense,
    myMonthlyExpense,
    netProfit,
    baseSettlementAmount: settlementCalc.baseSettlementAmount,
    finalSettlementAmount: settlementCalc.finalSettlementAmount,
    expectedSalary,
  };
}
