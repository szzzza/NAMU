import {
  collection,
  doc,
  getDocs,
  query,
  where,
  addDoc,
  updateDoc
} from 'firebase/firestore';
import { db } from '../firebase';
import { FinancialTransaction, FinancialReceivable, ExpensePayerType } from '../types/finance';
import { mergeExpensePayerForSync } from './expensePayerService';
import { getTaskContentLabel } from '../utils/taskContentUtils';
import { canCurrentUserViewFinance } from '../utils/scopedFirestoreQuery';

export type IncomeSourceType = 'TASK' | 'JOB_SEEKER';

export interface FeeItemPayload {
  sourceFeeId: string; // 'downPayment' | 'balance' | item.id
  feeType: 'downPayment' | 'balance' | 'itemized' | 'RECEIVABLE' | 'INCOME' | string;
  label?: string; // 카테고리/항목명
  amount: number;
  depositDate?: string; // YYYY-MM-DD (입금일자)
  dueDate?: string; // YYYY-MM-DD (미수금 납부예정일)
  paymentMethod?: 'bank_transfer' | 'cash' | 'card' | 'other' | string;
  counterparty?: string; // 거래처 / 사용처 / 입금자명
  bankAccount?: string; // 계좌 / 카드정보
  expensePayerType?: ExpensePayerType | '';
  expensePayerId?: string;
  expensePayerName?: string;
  memo?: string;
  isReceivable?: boolean;
}

export interface FeeSyncContext {
  sourceType: IncomeSourceType;
  sourceId: string; // taskId or seekerId
  customerId?: string;
  customerName?: string;
  managementNo?: string;
  taskId?: string;
  jobSeekerId?: string;
  taskSerialNumber?: string;
  taskContent?: string;
  fees: FeeItemPayload[];
  userProfile?: {
    uid?: string;
    displayName?: string;
  };
}

export interface FeeSyncResult {
  createdCount: number;
  updatedCount: number;
  cancelledCount: number;
  receivablesCreatedCount: number;
  receivablesUpdatedCount: number;
  receivablesPaidCount: number;
  totalProcessed: number;
}

export function normalizeDateStr(d?: string): string {
  if (!d) return '';
  const clean = String(d).trim().replace(/\.\s*/g, '-').replace(/\//g, '-').replace(/^-+|-+$/g, '');
  const parts = clean.split('-');
  if (parts.length === 3) {
    const y = parts[0].padStart(4, '20');
    const m = parts[1].padStart(2, '0');
    const day = parts[2].padStart(2, '0');
    return `${y}-${m}-${day}`;
  }
  return clean;
}

/**
 * Normalizes paymentMethod to valid FinancialTransaction union values
 */
function normalizePaymentMethod(method?: string): 'bank_transfer' | 'cash' | 'card' | 'other' {
  if (!method) return 'bank_transfer';
  if (method === 'cash' || method === 'bank_transfer' || method === 'card' || method === 'other') {
    return method;
  }
  if (method.includes('이체') || method.includes('계좌') || method.includes('bank')) return 'bank_transfer';
  if (method.includes('현금') || method.includes('cash')) return 'cash';
  if (method.includes('카드') || method.includes('card')) return 'card';
  return 'other';
}

/**
 * Synchronizes dedicated receivable records in `financial_receivables`
 */
export async function syncFeeToReceivable(context: FeeSyncContext): Promise<void> {
  if (!context.sourceId) return;

  try {
    // Query existing receivables matching this source
    const existingRecMap = new Map<string, { id: string; data: FinancialReceivable }>();

    try {
      const qDirect = query(
        collection(db, 'financial_receivables'),
        where('sourceType', '==', context.sourceType),
        where('sourceId', '==', context.sourceId)
      );
      const snapDirect = await getDocs(qDirect);
      snapDirect.forEach(d => {
        existingRecMap.set(d.id, { id: d.id, data: d.data() as FinancialReceivable });
      });
    } catch (e) {
      console.warn('[incomeSyncService] Receivable direct query fallback:', e);
    }

    if (context.taskId) {
      try {
        const qTask = query(
          collection(db, 'financial_receivables'),
          where('taskId', '==', context.taskId)
        );
        const snapTask = await getDocs(qTask);
        snapTask.forEach(d => {
          existingRecMap.set(d.id, { id: d.id, data: d.data() as FinancialReceivable });
        });
      } catch (e) {
        console.warn('[incomeSyncService] Receivable taskId query fallback:', e);
      }
    }

    const existingList = Array.from(existingRecMap.values());
    const processedFeeIds = new Set<string>();

    for (const fee of context.fees) {
      const isReceivableItem = fee.feeType === 'RECEIVABLE' || fee.isReceivable === true;
      const amount = Number(fee.amount) || 0;
      if (!isReceivableItem || amount <= 0) continue;

      const feeId = fee.sourceFeeId;
      processedFeeIds.add(feeId);

      const hasDepositDate = !!(fee.depositDate && fee.depositDate.trim());
      const matchingRec = existingList.find(r => r.data.sourceFeeId === feeId);

      if (!hasDepositDate) {
        const payload: Partial<FinancialReceivable> & Record<string, any> = {
          customerId: context.customerId || matchingRec?.data.customerId || '',
          customerName: context.customerName || matchingRec?.data.customerName || '',
          taskId: context.taskId || (context.sourceType === 'TASK' ? context.sourceId : '') || matchingRec?.data.taskId || '',
          jobSeekerId: context.jobSeekerId || (context.sourceType === 'JOB_SEEKER' ? context.sourceId : '') || matchingRec?.data.jobSeekerId || '',
          managementNo: context.managementNo || matchingRec?.data.managementNo || '',
          taskSerialNumber: context.taskSerialNumber || matchingRec?.data.taskSerialNumber || '',
          taskContent: context.taskContent || matchingRec?.data.taskContent || '',
          sourceType: context.sourceType,
          sourceId: context.sourceId,
          sourceFeeId: feeId,
          itemName: fee.label || '미수금',
          amount: amount,
          dueDate: fee.dueDate || matchingRec?.data.dueDate || '',
          depositDate: '',
          status: 'UNPAID',
          isActive: true,
          isDeleted: false,
          updatedAt: new Date().toISOString()
        };

        if (matchingRec) {
          await updateDoc(doc(db, 'financial_receivables', matchingRec.id), payload);
        } else {
          payload.createdById = context.userProfile?.uid || 'system';
          payload.createdByName = context.userProfile?.displayName || '시스템';
          payload.createdAt = new Date().toISOString();
          await addDoc(collection(db, 'financial_receivables'), payload);
        }
      } else {
        // Paid -> Mark status: "PAID" in financial_receivables
        if (matchingRec) {
          await updateDoc(doc(db, 'financial_receivables', matchingRec.id), {
            status: 'PAID',
            depositDate: fee.depositDate!.trim(),
            isActive: false,
            updatedAt: new Date().toISOString()
          });
        }
      }
    }

    // Check for removed receivable fee items
    for (const rec of existingList) {
      if (rec.data.sourceFeeId && !processedFeeIds.has(rec.data.sourceFeeId)) {
        if (rec.data.status !== 'CANCELLED' || rec.data.isActive !== false) {
          await updateDoc(doc(db, 'financial_receivables', rec.id), {
            status: 'CANCELLED',
            isActive: false,
            updatedAt: new Date().toISOString()
          });
        }
      }
    }
  } catch (err) {
    console.error('[incomeSyncService] Error during syncFeeToReceivable:', err);
  }
}

/**
 * Marks a receivable item as PAID
 */
export async function markReceivablePaid(
  sourceType: IncomeSourceType,
  sourceId: string,
  sourceFeeId: string,
  depositDate: string
): Promise<void> {
  try {
    const q = query(
      collection(db, 'financial_receivables'),
      where('sourceType', '==', sourceType),
      where('sourceId', '==', sourceId),
      where('sourceFeeId', '==', sourceFeeId)
    );
    const snap = await getDocs(q);
    for (const d of snap.docs) {
      await updateDoc(doc(db, 'financial_receivables', d.id), {
        status: 'PAID',
        depositDate: depositDate.trim(),
        isActive: false,
        updatedAt: new Date().toISOString()
      });
    }
  } catch (err) {
    console.error('[incomeSyncService] markReceivablePaid error:', err);
  }
}

/**
 * Restores a receivable item to UNPAID when deposit date is cleared
 */
export async function restoreReceivable(
  sourceType: IncomeSourceType,
  sourceId: string,
  sourceFeeId: string
): Promise<void> {
  try {
    const q = query(
      collection(db, 'financial_receivables'),
      where('sourceType', '==', sourceType),
      where('sourceId', '==', sourceId),
      where('sourceFeeId', '==', sourceFeeId)
    );
    const snap = await getDocs(q);
    for (const d of snap.docs) {
      await updateDoc(doc(db, 'financial_receivables', d.id), {
        status: 'UNPAID',
        depositDate: '',
        isActive: true,
        updatedAt: new Date().toISOString()
      });
    }
  } catch (err) {
    console.error('[incomeSyncService] restoreReceivable error:', err);
  }
}

/**
 * Synchronizes receivable items to Income records
 */
export async function syncReceivableToIncome(context: FeeSyncContext): Promise<FeeSyncResult> {
  return syncFeeToIncome(context);
}

/**
 * Synchronizes fee information with both `financial_transactions` and `financial_receivables`
 * 
 * Rules:
 * 1. If depositDate is empty:
 *    - Regular items -> Do not create income.
 *    - Receivable items (feeType: 'RECEIVABLE') -> Create/update record in `financial_receivables` with status: "UNPAID".
 * 2. When depositDate is entered:
 *    - Create/update record in `financial_transactions` with status: "completed", isActive: true.
 *    - If was receivable -> mark `financial_receivables` as status: "PAID", isActive: false.
 * 3. When depositDate is deleted:
 *    - Income transaction -> soft cancel (status: "CANCELLED", isActive: false).
 *    - Receivable record -> restore to status: "UNPAID", isActive: true.
 * 4. Idempotent deduplication via sourceType + sourceId + sourceFeeId.
 */
export async function syncFeeToIncome(context: FeeSyncContext): Promise<FeeSyncResult> {
  const result: FeeSyncResult = {
    createdCount: 0,
    updatedCount: 0,
    cancelledCount: 0,
    receivablesCreatedCount: 0,
    receivablesUpdatedCount: 0,
    receivablesPaidCount: 0,
    totalProcessed: 0
  };

  if (!context.sourceId) {
    console.warn('[incomeSyncService] Missing sourceId, skipping sync.');
    return result;
  }

  try {
    // 1. Sync receivables first
    await syncFeeToReceivable(context);

    // 2. Query existing transactions matching this entity
    const existingTxMap = new Map<string, { id: string; data: FinancialTransaction }>();

    try {
      const qDirect = query(
        collection(db, 'financial_transactions'),
        where('sourceType', '==', context.sourceType),
        where('sourceId', '==', context.sourceId)
      );
      const snapDirect = await getDocs(qDirect);
      snapDirect.forEach(d => {
        existingTxMap.set(d.id, { id: d.id, data: d.data() as FinancialTransaction });
      });
    } catch (e) {
      console.warn('[incomeSyncService] Direct source query fallback:', e);
    }

    if (context.taskId) {
      try {
        const qTask = query(
          collection(db, 'financial_transactions'),
          where('taskId', '==', context.taskId)
        );
        const snapTask = await getDocs(qTask);
        snapTask.forEach(d => {
          existingTxMap.set(d.id, { id: d.id, data: d.data() as FinancialTransaction });
        });
      } catch (e) {
        console.warn('[incomeSyncService] TaskId query fallback:', e);
      }
    }

    if (context.jobSeekerId) {
      try {
        const qSeeker = query(
          collection(db, 'financial_transactions'),
          where('jobSeekerId', '==', context.jobSeekerId)
        );
        const snapSeeker = await getDocs(qSeeker);
        snapSeeker.forEach(d => {
          existingTxMap.set(d.id, { id: d.id, data: d.data() as FinancialTransaction });
        });
      } catch (e) {
        console.warn('[incomeSyncService] JobSeekerId query fallback:', e);
      }
    }

    if (context.managementNo && context.managementNo.trim()) {
      try {
        const qMgmt = canCurrentUserViewFinance()
          ? query(
              collection(db, 'financial_transactions'),
              where('managementNo', '==', context.managementNo.trim())
            )
          : query(
              collection(db, 'financial_transactions'),
              where('sourceType', '==', context.sourceType),
              where('managementNo', '==', context.managementNo.trim())
            );
        const snapMgmt = await getDocs(qMgmt);
        snapMgmt.forEach(d => {
          existingTxMap.set(d.id, { id: d.id, data: d.data() as FinancialTransaction });
        });
      } catch (e) {
        console.warn('[incomeSyncService] ManagementNo query fallback:', e);
      }
    }

    const existingList = Array.from(existingTxMap.values());
    const processedFeeIds = new Set<string>();

    for (const fee of context.fees) {
      result.totalProcessed++;
      const feeId = fee.sourceFeeId;
      processedFeeIds.add(feeId);

      const hasDepositDate = !!(fee.depositDate && fee.depositDate.trim());
      const rawAmount = Number(fee.amount) || 0;
      const feeTypeUpper = (fee.feeType || '').toUpperCase();
      const isRefund =
        feeTypeUpper === 'REFUND' ||
        fee.label?.includes('환불') ||
        fee.label?.includes('매출조정') ||
        fee.memo?.includes('환불') ||
        fee.memo?.includes('매출조정');
      
      const lbl = (fee.label || '').trim();
      const mm = (fee.memo || '').trim();
      const isExplicitIncomeLabel = lbl.includes('수임료') || lbl.includes('계약금') || lbl.includes('착수금') || lbl.includes('잔금') || lbl.includes('미수금');
      
      const isExpense =
        !isRefund &&
        !isExplicitIncomeLabel &&
        (
          feeTypeUpper === 'EXPENSE' ||
          feeTypeUpper === '지출' ||
          feeTypeUpper === '정산' ||
          lbl.includes('지출') ||
          lbl.includes('정산') ||
          lbl.includes('글로벌링크') ||
          mm.includes('지출') ||
          mm.includes('정산') ||
          (rawAmount < 0)
        );
      const absAmount = Math.abs(rawAmount);

      const matchingTx = existingList.find(tx => {
        if (tx.data.sourceFeeId && tx.data.sourceFeeId === feeId) return true;
        if (fee.feeType === 'downPayment' && (tx.data.sourceFeeId === 'downPayment' || tx.data.sourceFeeId === 'down_payment' || tx.data.category?.includes('착수금') || tx.data.category?.includes('계약금'))) {
          return true;
        }
        if (fee.feeType === 'balance' && (tx.data.sourceFeeId === 'balance' || tx.data.category?.includes('잔금'))) {
          return true;
        }
        if ((isExpense || isRefund) && (tx.data.type === 'expense' || (tx.data as any).type === 'refund')) {
          if (tx.data.sourceFeeId === feeId) return true;
          if (fee.label && (tx.data.category === fee.label || tx.data.memo?.includes(fee.label))) {
            return true;
          }
        }
        return false;
      });

      const isDownPayment = fee.feeType === 'downPayment' || feeId === 'downPayment' || fee.label?.includes('계약금') || fee.label?.includes('착수금');
      const isBalance = fee.feeType === 'balance' || feeId === 'balance' || fee.label?.includes('잔금');

      const defaultCategory =
        (isDownPayment
          ? '계약금'
          : isBalance
          ? '잔금'
          : fee.label) ||
        (isExpense
          ? '정산 지출'
          : isRefund
          ? '환불/매출조정'
          : fee.feeType === 'RECEIVABLE'
          ? '미수금'
          : isDownPayment
          ? '계약금'
          : isBalance
          ? '잔금'
          : '수임료 (분할입금)');

      if (hasDepositDate) {
        const normDate = normalizeDateStr(fee.depositDate);
        const payload: Partial<FinancialTransaction> & Record<string, any> = {
          type: (isExpense || isRefund) ? 'expense' : 'income',
          category: defaultCategory,
          amount: absAmount,
          date: normDate,
          depositDate: normDate,
          paymentMethod: fee.paymentMethod
            ? normalizePaymentMethod(fee.paymentMethod)
            : (matchingTx?.data.paymentMethod || 'bank_transfer'),
          bankAccount: (fee.bankAccount && fee.bankAccount.trim()) ? fee.bankAccount.trim() : (matchingTx?.data.bankAccount || ''),
          counterpartyName: (fee.counterparty || '').trim(),
          memo: (fee.memo && fee.memo.trim())
            ? fee.memo.trim()
            : (matchingTx?.data.memo || (isExpense ? `[정산 지출] ${defaultCategory}` : isRefund ? `[환불] ${defaultCategory}` : (fee.label || ''))),
          customerId: context.customerId || matchingTx?.data.customerId || '',
          customerName: context.customerName || matchingTx?.data.customerName || '',
          managementNo: context.managementNo || matchingTx?.data.managementNo || '',
          taskId: context.taskId || matchingTx?.data.taskId || (context.sourceType === 'TASK' ? context.sourceId : ''),
          taskSerialNumber: context.taskSerialNumber || matchingTx?.data.taskSerialNumber || '',
          taskContent: context.taskContent || matchingTx?.data.taskContent || '',
          jobSeekerId: context.jobSeekerId || matchingTx?.data.jobSeekerId || (context.sourceType === 'JOB_SEEKER' ? context.sourceId : ''),
          sourceType: context.sourceType,
          sourceId: context.sourceId,
          sourceFeeId: feeId,
          status: 'completed',
          isActive: true,
          isDeleted: false,
          updatedAt: new Date().toISOString()
        };

        if (isExpense) {
          payload.expenseType = '정산비용';
          delete (payload as any).incomeType;

          // Preserve confirmed expense payer info & bankAccount on re-sync; never overwrite with blank
          const mergedPayer = mergeExpensePayerForSync(
            {
              bankAccount: fee.bankAccount,
              expensePayerType: fee.expensePayerType,
              expensePayerId: fee.expensePayerId,
              expensePayerName: fee.expensePayerName,
            },
            matchingTx?.data
          );
          payload.bankAccount = mergedPayer.bankAccount;
          if (mergedPayer.expensePayerType) {
            payload.expensePayerType = mergedPayer.expensePayerType;
            payload.expensePayerId = mergedPayer.expensePayerId ?? null;
            payload.expensePayerName = mergedPayer.expensePayerName ?? null;
          }
        } else if (isRefund) {
          payload.expenseType = '환불/매출조정';
          delete (payload as any).incomeType;
        } else {
          payload.incomeType = '수임료';
          delete (payload as any).expenseType;
        }

        if (matchingTx) {
          await updateDoc(doc(db, 'financial_transactions', matchingTx.id), payload);
          result.updatedCount++;
        } else {
          payload.createdById = context.userProfile?.uid || 'system';
          payload.createdByName = context.userProfile?.displayName || '시스템';
          payload.createdAt = new Date().toISOString();

          await addDoc(collection(db, 'financial_transactions'), payload);
          result.createdCount++;
        }
      } else {
        // No deposit date
        if (matchingTx) {
          if (matchingTx.data.status !== 'CANCELLED' || matchingTx.data.isActive !== false) {
            await updateDoc(doc(db, 'financial_transactions', matchingTx.id), {
              status: 'CANCELLED',
              isActive: false,
              updatedAt: new Date().toISOString()
            });
            result.cancelledCount++;
          }
        }
      }
    }

    // Check for removed fee items
    for (const tx of existingList) {
      if (
        tx.data.sourceFeeId &&
        !processedFeeIds.has(tx.data.sourceFeeId) &&
        (tx.data.incomeType === '수임료' || tx.data.category?.includes('수임료') || tx.data.category?.includes('정산') || tx.data.memo?.includes('정산 지출') || tx.data.type === 'expense')
      ) {
        if (tx.data.status !== 'CANCELLED' || tx.data.isActive !== false) {
          await updateDoc(doc(db, 'financial_transactions', tx.id), {
            status: 'CANCELLED',
            isActive: false,
            updatedAt: new Date().toISOString()
          });
          result.cancelledCount++;
        }
      }
    }

    console.log(`[incomeSyncService] Sync finished for ${context.sourceType} ${context.sourceId}:`, result);
  } catch (error) {
    console.error('[incomeSyncService] Error during fee sync:', error);
  }

  return result;
}

/**
 * Synchronizes fees from a Task entity to Income and Receivable records.
 */
export async function syncTaskFeesToIncome(
  task: any,
  userProfile?: { uid?: string; displayName?: string }
): Promise<FeeSyncResult> {
  if (!task || !task.id) {
    return {
      createdCount: 0,
      updatedCount: 0,
      cancelledCount: 0,
      receivablesCreatedCount: 0,
      receivablesUpdatedCount: 0,
      receivablesPaidCount: 0,
      totalProcessed: 0
    };
  }

  const taskContentLabel = getTaskContentLabel(task.taskContent, task.customTaskContent);
  const fees: FeeItemPayload[] = [];

  // 1. 계약금 (Down Payment)
  const downPaymentAmount = Number(task.downPayment) || 0;
  fees.push({
    sourceFeeId: 'downPayment',
    feeType: 'downPayment',
    label: '계약금',
    amount: downPaymentAmount,
    depositDate: task.downPaymentDate || '',
    paymentMethod: task.paymentMethod || 'bank_transfer',
    memo: taskContentLabel ? `[계약금] ${taskContentLabel}` : '계약금'
  });

  // 2. 분할 입금 / 미수금 / 항목별 수임료 (itemizedFees)
  if (Array.isArray(task.itemizedFees)) {
    task.itemizedFees.forEach((item: any, idx: number) => {
      const itemFeeId = item.id || `itemized_${idx}`;
      const feeTypeUpper = (item.feeType || '').toUpperCase();
      const isRefund =
        feeTypeUpper === 'REFUND' ||
        item.label?.includes('환불') ||
        item.label?.includes('매출조정') ||
        item.memo?.includes('환불') ||
        item.memo?.includes('매출조정');
      const lbl = (item.label || '').trim();
      const mm = (item.memo || '').trim();
      const isExplicitIncomeLabel = lbl.includes('수임료') || lbl.includes('계약금') || lbl.includes('착수금') || lbl.includes('잔금') || lbl.includes('미수금');

      const isExpense =
        !isRefund &&
        !isExplicitIncomeLabel &&
        (
          feeTypeUpper === 'EXPENSE' ||
          feeTypeUpper === '지출' ||
          feeTypeUpper === '정산' ||
          lbl.includes('지출') ||
          lbl.includes('정산') ||
          lbl.includes('글로벌링크') ||
          mm.includes('지출') ||
          mm.includes('정산') ||
          (Number(item.amount) < 0)
        );
      const isReceivable = feeTypeUpper === 'RECEIVABLE';
      const absAmount = Math.abs(Number(item.amount) || 0);

      fees.push({
        sourceFeeId: itemFeeId,
        feeType: item.feeType || (isExpense ? 'EXPENSE' : isRefund ? 'REFUND' : isReceivable ? 'RECEIVABLE' : 'INCOME'),
        label: item.label
          ? item.label
          : isExpense
          ? '정산 지출'
          : isRefund
          ? '환불/매출조정'
          : isReceivable
          ? '미수금'
          : '수임료 (분할입금)',
        amount: absAmount,
        depositDate: item.date || '',
        dueDate: item.dueDate || '',
        paymentMethod: item.paymentMethod || task.paymentMethod || '',
        counterparty: item.counterparty || '',
        bankAccount: item.bankAccount || '',
        expensePayerType: item.expensePayerType || '',
        expensePayerId: item.expensePayerId || '',
        expensePayerName: item.expensePayerName || '',
        memo: item.memo || '',
        isReceivable: isReceivable,
      });
    });
  }

  // 3. 잔금 (Balance)
  const balanceAmount = Number(task.balance) || 0;
  fees.push({
    sourceFeeId: 'balance',
    feeType: 'balance',
    label: '잔금',
    amount: balanceAmount,
    depositDate: task.balanceDate || '',
    paymentMethod: task.paymentMethod || 'bank_transfer',
    memo: taskContentLabel ? `[잔금] ${taskContentLabel}` : '잔금'
  });

  const context: FeeSyncContext = {
    sourceType: 'TASK',
    sourceId: task.id,
    customerId: task.customerId || '',
    customerName: (task.customerNameKor && task.customerNameKor.trim()) ? task.customerNameKor.trim() : (task.customerName || ''),
    managementNo: task.managementNo || '',
    taskId: task.id,
    jobSeekerId: task.jobSeekerId || task.foreignJobSeekerId || '',
    taskSerialNumber: task.serialNumber || '',
    taskContent: taskContentLabel,
    fees,
    userProfile
  };

  return syncFeeToIncome(context);
}

/**
 * Synchronizes fees from a JobSeeker (Foreign Job Seeker) entity to Income and Receivable records.
 */
export async function syncJobSeekerFeesToIncome(
  seeker: any,
  userProfile?: { uid?: string; displayName?: string }
): Promise<FeeSyncResult> {
  const seekerId = seeker?.id || seeker?.jobSeekerId || seeker?.foreignJobSeekerId;
  if (!seeker || !seekerId) {
    return {
      createdCount: 0,
      updatedCount: 0,
      cancelledCount: 0,
      receivablesCreatedCount: 0,
      receivablesUpdatedCount: 0,
      receivablesPaidCount: 0,
      totalProcessed: 0
    };
  }

  const fees: FeeItemPayload[] = [];

  // 1. 계약금 (Down Payment)
  const downPaymentAmount = Number(seeker.downPayment) || 0;
  fees.push({
    sourceFeeId: 'downPayment',
    feeType: 'downPayment',
    label: '계약금',
    amount: downPaymentAmount,
    depositDate: seeker.downPaymentDate || '',
    paymentMethod: seeker.paymentMethod || 'bank_transfer',
    memo: seeker.name ? `[계약금] ${seeker.name}` : '계약금'
  });

  // 2. 분할 입금 / 미수금 / 항목별 수임료 (itemizedFees)
  if (Array.isArray(seeker.itemizedFees)) {
    seeker.itemizedFees.forEach((item: any, idx: number) => {
      const itemFeeId = item.id || `itemized_${idx}`;
      const feeTypeUpper = (item.feeType || '').toUpperCase();
      const isRefund =
        feeTypeUpper === 'REFUND' ||
        item.label?.includes('환불') ||
        item.label?.includes('매출조정') ||
        item.memo?.includes('환불') ||
        item.memo?.includes('매출조정');

      const lbl = (item.label || '').trim();
      const mm = (item.memo || '').trim();
      const isExplicitIncomeLabel = lbl.includes('수임료') || lbl.includes('계약금') || lbl.includes('착수금') || lbl.includes('잔금') || lbl.includes('미수금');

      const isExpense =
        !isRefund &&
        !isExplicitIncomeLabel &&
        (
          feeTypeUpper === 'EXPENSE' ||
          feeTypeUpper === '지출' ||
          feeTypeUpper === '정산' ||
          lbl.includes('지출') ||
          lbl.includes('정산') ||
          lbl.includes('글로벌링크') ||
          mm.includes('지출') ||
          mm.includes('정산') ||
          (Number(item.amount) < 0)
        );
      const isReceivable = feeTypeUpper === 'RECEIVABLE';
      const absAmount = Math.abs(Number(item.amount) || 0);

      fees.push({
        sourceFeeId: itemFeeId,
        feeType: item.feeType || (isExpense ? 'EXPENSE' : isRefund ? 'REFUND' : isReceivable ? 'RECEIVABLE' : 'INCOME'),
        label: item.label
          ? item.label
          : isExpense
          ? '정산 지출'
          : isRefund
          ? '환불/매출조정'
          : isReceivable
          ? '미수금'
          : '수임료 (분할입금)',
        amount: absAmount,
        depositDate: item.date || '',
        dueDate: item.dueDate || '',
        paymentMethod: item.paymentMethod || seeker.paymentMethod || '',
        counterparty: item.counterparty || '',
        bankAccount: item.bankAccount || '',
        expensePayerType: item.expensePayerType || '',
        expensePayerId: item.expensePayerId || '',
        expensePayerName: item.expensePayerName || '',
        memo: item.memo || '',
        isReceivable: isReceivable,
      });
    });
  }

  // 3. 잔금 (Balance)
  const balanceAmount = Number(seeker.balance) || 0;
  fees.push({
    sourceFeeId: 'balance',
    feeType: 'balance',
    label: '잔금',
    amount: balanceAmount,
    depositDate: seeker.balanceDate || '',
    paymentMethod: seeker.paymentMethod || 'bank_transfer',
    memo: seeker.name ? `[잔금] ${seeker.name}` : '잔금'
  });

  const context: FeeSyncContext = {
    sourceType: 'JOB_SEEKER',
    sourceId: seekerId,
    customerId: seeker.customerId || '',
    customerName: (seeker.nameKor && seeker.nameKor.trim()) ? seeker.nameKor.trim() : (seeker.name || seeker.customerName || ''),
    managementNo: seeker.managementNo || '',
    taskId: seeker.taskId || '',
    jobSeekerId: seekerId,
    taskSerialNumber: seeker.taskSerialNumber || '',
    taskContent: seeker.taskContent || '',
    fees,
    userProfile
  };

  return syncFeeToIncome(context);
}

/**
 * Updates a specific income entry directly when fee info changes.
 */
export async function updateIncomeFromFee(
  sourceType: IncomeSourceType,
  sourceId: string,
  sourceFeeId: string,
  updates: Partial<FinancialTransaction>
): Promise<void> {
  try {
    const q = query(
      collection(db, 'financial_transactions'),
      where('sourceType', '==', sourceType),
      where('sourceId', '==', sourceId),
      where('sourceFeeId', '==', sourceFeeId)
    );
    const snap = await getDocs(q);
    if (!snap.empty) {
      const targetDoc = snap.docs[0];
      await updateDoc(doc(db, 'financial_transactions', targetDoc.id), {
        ...updates,
        updatedAt: new Date().toISOString()
      });
    }
  } catch (err) {
    console.error('[incomeSyncService] updateIncomeFromFee error:', err);
  }
}

/**
 * Soft-cancels an income entry (status: "CANCELLED", isActive: false) when depositDate is cleared.
 */
export async function cancelIncomeFromFee(
  sourceId: string,
  sourceFeeId: string,
  sourceType?: IncomeSourceType
): Promise<void> {
  try {
    let q;
    if (sourceType) {
      q = query(
        collection(db, 'financial_transactions'),
        where('sourceType', '==', sourceType),
        where('sourceId', '==', sourceId),
        where('sourceFeeId', '==', sourceFeeId)
      );
    } else {
      q = query(
        collection(db, 'financial_transactions'),
        where('sourceId', '==', sourceId),
        where('sourceFeeId', '==', sourceFeeId)
      );
    }
    const snap = await getDocs(q);
    for (const d of snap.docs) {
      await updateDoc(doc(db, 'financial_transactions', d.id), {
        status: 'CANCELLED',
        isActive: false,
        updatedAt: new Date().toISOString()
      });
    }
  } catch (err) {
    console.error('[incomeSyncService] cancelIncomeFromFee error:', err);
  }
}
