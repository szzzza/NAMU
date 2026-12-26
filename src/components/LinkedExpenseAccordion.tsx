import React, { useState, useEffect, useMemo } from 'react';
import { ChevronDown, Receipt, ExternalLink, FileText, Loader2 } from 'lucide-react';
import { db } from '../firebase';
import { collection, query, where, onSnapshot, doc } from 'firebase/firestore';
import { cn } from '../lib/utils';
import { getDriveFileStreamUrl } from '../services/googleApiService';
import { openDocumentListPreview } from '../utils/documentPreviewSort';
import { FinancialTransaction } from '../types/finance';
import { canCurrentUserViewFinance, isOwnTaskScope } from '../utils/scopedFirestoreQuery';

const formatWithCommas = (num?: number | null) => {
  if (num === undefined || num === null || isNaN(num)) return '0';
  return num.toLocaleString('ko-KR');
};

interface ItemizedFee {
  id?: string;
  label?: string;
  amount?: number;
  date?: string;
  feeType?: string;
  memo?: string;
  paymentMethod?: string;
  receiptUrl?: string;
}

interface LinkedExpenseAccordionProps {
  taskId?: string;
  taskSerialNumber?: string;
  jobSeekerId?: string;
  managementNo?: string;
  customerId?: string;
  itemizedFees?: ItemizedFee[];
  totalFee?: number;
  paidFee?: number;
  downPayment?: number;
  downPaymentDate?: string;
  isDownPaymentPaid?: boolean;
  balance?: number;
  balanceDate?: string;
  isBalancePaid?: boolean;
  className?: string;
  defaultOpen?: boolean;
}

const PAYMENT_METHODS: Record<string, string> = {
  card: '카드',
  bank_transfer: '계좌이체',
  cash: '현금',
  other: '기타',
};

export default function LinkedExpenseAccordion({
  taskId,
  taskSerialNumber,
  jobSeekerId,
  managementNo,
  customerId,
  itemizedFees,
  totalFee,
  paidFee,
  downPayment,
  downPaymentDate,
  isDownPaymentPaid,
  balance,
  balanceDate,
  isBalancePaid,
  className,
  defaultOpen = false,
}: LinkedExpenseAccordionProps) {
  const [isOpen, setIsOpen] = useState(defaultOpen);
  const [firestoreExpenses, setFirestoreExpenses] = useState<FinancialTransaction[]>([]);
  const [firestoreRefunds, setFirestoreRefunds] = useState<FinancialTransaction[]>([]);
  const [firestoreIncomes, setFirestoreIncomes] = useState<FinancialTransaction[]>([]);
  const [taskDataFromDb, setTaskDataFromDb] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  // If props are missing, listen to Firestore task or job seeker to retrieve fee data
  useEffect(() => {
    if (!taskId && !jobSeekerId) return;

    // 본인 범위(own) 사원이 구직자 화면에서 타 직원 업무가 연결된 카드를 볼 때
    // tasks/{taskId} 구독이 permission-denied 되지 않도록 jobSeekerId가 있으면 구직자 문서를 우선 구독
    const preferSeekerListener = isOwnTaskScope() && !!jobSeekerId;

    if (taskId && !preferSeekerListener) {
      const unsub = onSnapshot(doc(db, 'tasks', taskId), (snap) => {
        if (snap.exists()) {
          setTaskDataFromDb(snap.data());
        }
      }, () => {});
      return () => unsub();
    } else if (jobSeekerId) {
      const unsub = onSnapshot(doc(db, 'foreign_job_seekers', jobSeekerId), (snap) => {
        if (snap.exists()) {
          setTaskDataFromDb(snap.data());
        }
      }, () => {});
      return () => unsub();
    }
  }, [taskId, jobSeekerId]);

  // Real-time listener for financial_transactions matching this task or job seeker
  useEffect(() => {
    // Only subscribe if at least one identifier is present
    if (!taskId && !jobSeekerId && !managementNo) {
      setFirestoreExpenses([]);
      setFirestoreRefunds([]);
      setFirestoreIncomes([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    const unsubs: (() => void)[] = [];
    const txMap = new Map<string, FinancialTransaction>();
    const refMap = new Map<string, FinancialTransaction>();
    const incMap = new Map<string, FinancialTransaction>();

    const handleSnapshot = (snap: any) => {
      snap.docs.forEach((docSnap: any) => {
        const data = { id: docSnap.id, ...docSnap.data() } as FinancialTransaction;
        if (data.isDeleted || data.status === 'CANCELLED' || data.status === 'cancelled') {
          return;
        }
        const isRefund =
          (data as any).type === 'refund' ||
          (data as any).incomeType === '환불/매출조정' ||
          (data as any).expenseType === '환불/매출조정' ||
          data.category?.includes('환불') ||
          data.category?.includes('매출조정') ||
          data.memo?.includes('환불') ||
          data.memo?.includes('매출조정');

        const catStr = String(data.category || '').trim();
        const memoStr = String(data.memo || '').trim();
        const isExplicitIncome =
          (data as any).incomeType === '수임료' ||
          catStr.includes('수임료') ||
          catStr.includes('계약금') ||
          catStr.includes('착수금') ||
          catStr.includes('잔금') ||
          catStr.includes('미수금');

        const isExpense =
          data.type === 'expense' ||
          (data as any).expenseType === '정산비용' ||
          (!isExplicitIncome && (
            catStr.includes('지출') ||
            catStr.includes('정산') ||
            catStr.includes('글로벌링크') ||
            memoStr.includes('지출') ||
            memoStr.includes('정산') ||
            memoStr.includes('글로벌링크')
          ));

        if (isRefund) {
          refMap.set(docSnap.id, data);
        } else if (isExpense) {
          txMap.set(docSnap.id, data);
        } else if (data.type === 'income') {
          incMap.set(docSnap.id, data);
        }
      });
      setFirestoreExpenses(Array.from(txMap.values()));
      setFirestoreRefunds(Array.from(refMap.values()));
      setFirestoreIncomes(Array.from(incMap.values()));
      setLoading(false);
    };

    try {
      const hasFinanceView = canCurrentUserViewFinance();
      if (taskId) {
        // Query by taskId
        const qTask = query(
          collection(db, 'financial_transactions'),
          where('taskId', '==', taskId)
        );
        unsubs.push(onSnapshot(qTask, handleSnapshot, () => setLoading(false)));

        // Query by sourceId == taskId (add sourceType filter for non-finance users to match firestore.rules)
        const qSourceTask = hasFinanceView
          ? query(
              collection(db, 'financial_transactions'),
              where('sourceId', '==', taskId)
            )
          : query(
              collection(db, 'financial_transactions'),
              where('sourceType', '==', 'TASK'),
              where('sourceId', '==', taskId)
            );
        unsubs.push(onSnapshot(qSourceTask, handleSnapshot, () => setLoading(false)));
      }

      if (jobSeekerId) {
        // Query by jobSeekerId
        const qSeeker = query(
          collection(db, 'financial_transactions'),
          where('jobSeekerId', '==', jobSeekerId)
        );
        unsubs.push(onSnapshot(qSeeker, handleSnapshot, () => setLoading(false)));

        // Query by sourceId == jobSeekerId (add sourceType filter for non-finance users to match firestore.rules)
        const qSourceSeeker = hasFinanceView
          ? query(
              collection(db, 'financial_transactions'),
              where('sourceId', '==', jobSeekerId)
            )
          : query(
              collection(db, 'financial_transactions'),
              where('sourceType', '==', 'JOB_SEEKER'),
              where('sourceId', '==', jobSeekerId)
            );
        unsubs.push(onSnapshot(qSourceSeeker, handleSnapshot, () => setLoading(false)));
      }

      if (managementNo && managementNo.trim() && hasFinanceView) {
        const qMgmt = query(
          collection(db, 'financial_transactions'),
          where('managementNo', '==', managementNo.trim())
        );
        unsubs.push(onSnapshot(qMgmt, handleSnapshot, () => setLoading(false)));
      }
    } catch (err) {
      console.error('[LinkedExpenseAccordion] Subscription error:', err);
      setLoading(false);
    }

    return () => {
      unsubs.forEach((unsub) => unsub());
    };
  }, [taskId, jobSeekerId, managementNo]);

  // Merge Firestore expenses and local itemizedFees (feeType === 'EXPENSE')
  const mergedExpenses = useMemo(() => {
    const list: Array<{
      id: string;
      date: string;
      category: string;
      memo: string;
      paymentMethod: string;
      amount: number;
      receiptUrl?: string;
      source: 'firestore' | 'itemized';
      isRefund?: boolean;
    }> = [];

    const existingFeeIds = new Set<string>();

    firestoreExpenses.forEach((tx) => {
      if (tx.sourceFeeId) {
        existingFeeIds.add(tx.sourceFeeId);
      }
      list.push({
        id: tx.id,
        date: tx.date || tx.depositDate || '',
        category: tx.category || '지출',
        memo: tx.memo || '',
        paymentMethod: tx.paymentMethod ? PAYMENT_METHODS[tx.paymentMethod] || tx.paymentMethod : '',
        amount: Math.abs(Number(tx.amount) || 0),
        receiptUrl: tx.receiptUrl,
        source: 'firestore',
        isRefund: false,
      });
    });

    // 환불/매출조정 거래도 지출 항목에 함께 포함
    firestoreRefunds.forEach((tx) => {
      if (tx.sourceFeeId) {
        existingFeeIds.add(tx.sourceFeeId);
      }
      list.push({
        id: tx.id,
        date: tx.date || tx.depositDate || '',
        category: tx.category || '환불/매출조정',
        memo: tx.memo || '',
        paymentMethod: tx.paymentMethod ? PAYMENT_METHODS[tx.paymentMethod] || tx.paymentMethod : '',
        amount: Math.abs(Number(tx.amount) || 0),
        receiptUrl: tx.receiptUrl,
        source: 'firestore',
        isRefund: true,
      });
    });

    // Also include any local itemizedFees with feeType === 'EXPENSE' or 'REFUND' that aren't yet in Firestore
    if (itemizedFees && Array.isArray(itemizedFees)) {
      itemizedFees.forEach((fee, idx) => {
        const feeTypeUpper = (fee.feeType || '').toUpperCase();
        const isRefund = feeTypeUpper === 'REFUND' || fee.label?.includes('환불') || fee.label?.includes('매출조정');
        const isExpense = feeTypeUpper === 'EXPENSE' || (!isRefund && Number(fee.amount) < 0);

        if ((isExpense || isRefund) && (fee.amount || 0) > 0) {
          const feeId = fee.id || `fee-${isRefund ? 'refund' : 'expense'}-${idx}`;
          if (!existingFeeIds.has(feeId)) {
            list.push({
              id: feeId,
              date: fee.date || (fee as any).depositDate || '',
              category: fee.label || (isRefund ? '환불/매출조정' : '지출/정산'),
              memo: fee.memo || '',
              paymentMethod: fee.paymentMethod ? PAYMENT_METHODS[fee.paymentMethod] || fee.paymentMethod : '',
              amount: Math.abs(Number(fee.amount) || 0),
              receiptUrl: fee.receiptUrl,
              source: 'itemized',
              isRefund,
            });
          }
        }
      });
    }

    // Sort by date descending
    return list.sort((a, b) => {
      if (!a.date && !b.date) return 0;
      if (!a.date) return 1;
      if (!b.date) return -1;
      return b.date.localeCompare(a.date);
    });
  }, [firestoreExpenses, firestoreRefunds, itemizedFees]);

  // Compute total expense amount (환불/매출조정 포함)
  const totalExpense = useMemo(() => {
    return mergedExpenses.reduce((sum, item) => sum + (item.amount || 0), 0);
  }, [mergedExpenses]);

  // 환불 및 순수 지출 세부 합계 계산
  const refundTotal = useMemo(() => {
    return mergedExpenses.filter((item) => item.isRefund).reduce((sum, item) => sum + (item.amount || 0), 0);
  }, [mergedExpenses]);

  const regularExpenseTotal = useMemo(() => {
    return mergedExpenses.filter((item) => !item.isRefund).reduce((sum, item) => sum + (item.amount || 0), 0);
  }, [mergedExpenses]);

  // 납부된 수임료 계산 (계약금 납부액 + 잔금 납부액 + 항목별 수임료/미수금 납부액)
  const effectivePaidFee = useMemo(() => {
    if (paidFee !== undefined && paidFee >= 0) {
      return paidFee;
    }

    // 1. 계약금 납부 여부 및 납부액 (입금일자가 있거나 완납 체크된 경우)
    const dpAmount = downPayment !== undefined ? (Number(downPayment) || 0) : (Number(taskDataFromDb?.downPayment) || 0);
    const dpDate = downPaymentDate !== undefined ? downPaymentDate : (taskDataFromDb?.downPaymentDate || '');
    const dpPaid = isDownPaymentPaid !== undefined ? isDownPaymentPaid : (taskDataFromDb?.isDownPaymentPaid ?? false);
    const isDpCollected = !!(dpDate && dpDate.trim()) || dpPaid;
    const dpCollectedAmount = isDpCollected ? dpAmount : 0;

    // 2. 잔금 납부 여부 및 납부액 (입금일자가 있거나 완납 체크된 경우)
    const balAmount = balance !== undefined ? (Number(balance) || 0) : (Number(taskDataFromDb?.balance) || 0);
    const balDate = balanceDate !== undefined ? balanceDate : (taskDataFromDb?.balanceDate || '');
    const balPaid = isBalancePaid !== undefined ? isBalancePaid : (taskDataFromDb?.isBalancePaid ?? false);
    const isBalCollected = !!(balDate && balDate.trim()) || balPaid;
    const balCollectedAmount = isBalCollected ? balAmount : 0;

    // 3. 항목별 수임료/미수금 납부 여부 및 납부액 (지출/정산, 환불/매출조정 제외)
    const feesList = (itemizedFees && itemizedFees.length > 0) ? itemizedFees : (taskDataFromDb?.itemizedFees || []);
    let itemizedCollectedAmount = 0;
    if (Array.isArray(feesList)) {
      feesList.forEach((fee: any) => {
        const feeTypeUpper = (fee.feeType || '').toUpperCase();
        const isRefund = feeTypeUpper === 'REFUND' || fee.label?.includes('환불') || fee.label?.includes('매출조정');
        const isExpense = feeTypeUpper === 'EXPENSE';
        if (!isExpense && !isRefund) {
          const hasDate = !!((fee.date && fee.date.trim()) || (fee.depositDate && fee.depositDate.trim()) || fee.isPaid);
          if (hasDate) {
            itemizedCollectedAmount += Math.abs(Number(fee.amount) || 0);
          }
        }
      });
    }

    const calculatedFromForm = dpCollectedAmount + balCollectedAmount + itemizedCollectedAmount;

    // 4. Firestore 수임료 입금 트랜잭션이 있을 경우 합산/보정
    if (calculatedFromForm === 0 && firestoreIncomes.length > 0) {
      const sumFirestoreIncomes = firestoreIncomes.reduce((sum, tx) => sum + Math.abs(Number(tx.amount) || 0), 0);
      if (sumFirestoreIncomes > 0) return sumFirestoreIncomes;
    }

    return calculatedFromForm;
  }, [
    paidFee,
    downPayment,
    downPaymentDate,
    isDownPaymentPaid,
    balance,
    balanceDate,
    isBalancePaid,
    itemizedFees,
    taskDataFromDb,
    firestoreIncomes
  ]);

  // 순수익 = 납부된 수임료 - 총 지출 (환불/매출조정 포함)
  const netProfit = useMemo(() => {
    return effectivePaidFee - totalExpense;
  }, [effectivePaidFee, totalExpense]);

  return (
    <div
      className={cn(
        "rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 overflow-hidden shadow-xs transition-all",
        className
      )}
    >
      {/* Accordion Header */}
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className="w-full px-5 py-4 flex items-center justify-between gap-4 bg-neutral-50/70 hover:bg-neutral-100/70 dark:bg-neutral-800/40 dark:hover:bg-neutral-800/70 transition-colors text-left select-none cursor-pointer group"
        aria-expanded={isOpen}
      >
        <div className="flex items-center gap-2.5">
          <div className="p-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 group-hover:scale-105 transition-transform">
            <Receipt size={16} />
          </div>
          <span className="text-sm font-bold text-neutral-800 dark:text-neutral-100">
            지출
          </span>
          {mergedExpenses.length > 0 && (
            <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
              {mergedExpenses.length}건
            </span>
          )}
          {loading && (
            <Loader2 size={13} className="animate-spin text-neutral-400" />
          )}
        </div>

        <div className="flex items-center gap-3 sm:gap-4">
          <div className="flex items-center gap-2 sm:gap-3 text-right">
            <div className="text-right">
              <div className="text-[10px] text-neutral-400 font-medium">납부 수임료</div>
              <span className="text-xs sm:text-sm font-bold text-neutral-700 dark:text-neutral-200 tracking-tight">
                {formatWithCommas(effectivePaidFee)}원
              </span>
            </div>
            <div className="h-6 w-px bg-neutral-200 dark:bg-neutral-700" />
            <div className="text-right">
              <div className="text-[10px] text-neutral-400 font-medium">총 지출 (환불 포함)</div>
              <span className="text-xs sm:text-sm font-extrabold text-rose-600 dark:text-rose-400 tracking-tight">
                {formatWithCommas(totalExpense)}원
              </span>
            </div>
            <div className="h-6 w-px bg-neutral-200 dark:bg-neutral-700" />
            <div className="text-right">
              <div className="text-[10px] text-neutral-400 font-medium">순수익</div>
              <span className={cn(
                "text-xs sm:text-sm font-black tracking-tight",
                netProfit >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
              )}>
                {formatWithCommas(netProfit)}원
              </span>
            </div>
          </div>
          <div className="p-1 rounded-full text-neutral-400 group-hover:text-neutral-700 dark:group-hover:text-neutral-200 transition-colors">
            <ChevronDown
              size={18}
              className={cn(
                "transition-transform duration-200",
                isOpen && "rotate-180 text-rose-600 dark:text-rose-400"
              )}
            />
          </div>
        </div>
      </button>

      {/* Accordion Content */}
      {isOpen && (
        <div className="p-4 sm:p-5 border-t border-neutral-100 dark:border-neutral-800 bg-white dark:bg-neutral-900 space-y-3">
          {mergedExpenses.length === 0 ? (
            <div className="space-y-3">
              <div className="py-4 text-center text-xs text-neutral-400 dark:text-neutral-500">
                해당 업무와 연동되어 저장된 지출 내역이 없습니다.
              </div>
              <div className="rounded-xl border border-neutral-200 dark:border-neutral-700 overflow-hidden text-xs">
                <div className="p-3 bg-rose-50/30 dark:bg-rose-950/20 flex items-center justify-between font-bold text-neutral-800 dark:text-neutral-200 border-b border-neutral-200/60 dark:border-neutral-700/60">
                  <span>총 지출 합계 (0건)</span>
                  <span className="text-rose-600 dark:text-rose-400 font-extrabold text-sm">0원</span>
                </div>
                <div className="p-3 bg-emerald-50/50 dark:bg-emerald-950/20 flex items-center justify-between font-bold">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-extrabold text-neutral-900 dark:text-white text-sm">순수익</span>
                    <span className="text-[11px] font-normal text-neutral-500 dark:text-neutral-400">
                      (납부 수임료 {formatWithCommas(effectivePaidFee)}원 - 총 지출 0원)
                    </span>
                  </div>
                  <span className={cn(
                    "font-black text-sm",
                    netProfit >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
                  )}>
                    {formatWithCommas(netProfit)}원
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-neutral-100 dark:border-neutral-800">
              <table className="w-full text-left text-xs">
                <thead className="bg-neutral-50 dark:bg-neutral-800/60 text-neutral-500 dark:text-neutral-400 font-semibold border-b border-neutral-100 dark:border-neutral-800">
                  <tr>
                    <th className="py-2.5 px-3 whitespace-nowrap">일자</th>
                    <th className="py-2.5 px-3 whitespace-nowrap">지출 항목(카테고리)</th>
                    <th className="py-2.5 px-3 whitespace-nowrap hidden sm:table-cell">비고 / 내용</th>
                    <th className="py-2.5 px-3 whitespace-nowrap hidden md:table-cell">결제수단</th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">지출금액</th>
                    <th className="py-2.5 px-3 text-center whitespace-nowrap w-16">증빙</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                  {mergedExpenses.map((exp) => (
                    <tr
                      key={exp.id}
                      className="hover:bg-neutral-50/50 dark:hover:bg-neutral-800/30 transition-colors"
                    >
                      <td className="py-2.5 px-3 font-mono text-neutral-600 dark:text-neutral-300 whitespace-nowrap">
                        {exp.date || '-'}
                      </td>
                      <td className="py-2.5 px-3 font-bold text-neutral-800 dark:text-neutral-200">
                        <span className={cn(
                          "inline-block px-2 py-0.5 rounded text-[11px] font-semibold border",
                          exp.isRefund
                            ? "bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300 border-amber-200/50 dark:border-amber-900/40"
                            : "bg-rose-50 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300 border-rose-200/50 dark:border-rose-900/40"
                        )}>
                          {exp.category}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-neutral-600 dark:text-neutral-400 max-w-[200px] truncate hidden sm:table-cell" title={exp.memo}>
                        {exp.memo || '-'}
                      </td>
                      <td className="py-2.5 px-3 text-neutral-500 dark:text-neutral-400 whitespace-nowrap hidden md:table-cell">
                        {exp.paymentMethod || '-'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-extrabold text-rose-600 dark:text-rose-400 whitespace-nowrap">
                        {formatWithCommas(exp.amount)}원
                      </td>
                      <td className="py-2.5 px-3 text-center whitespace-nowrap">
                        {exp.receiptUrl ? (
                          <button
                            type="button"
                            onClick={() => {
                              const receiptExpenses = mergedExpenses.filter((e) => Boolean(e.receiptUrl));
                              const items = receiptExpenses.map((e) => ({
                                url: e.receiptUrl,
                                name: e.category ? `${e.category}_영수증` : '영수증',
                                subtitle: e.date || undefined,
                              }));
                              const clickedIdx = Math.max(
                                0,
                                receiptExpenses.findIndex((e) => e.id === exp.id)
                              );
                              openDocumentListPreview(items, clickedIdx);
                            }}
                            className="inline-flex items-center gap-1 text-[11px] text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                            title="증빙/영수증 보기"
                          >
                            <FileText size={13} />
                          </button>
                        ) : (
                          <span className="text-neutral-300 dark:text-neutral-600">-</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-rose-50/30 dark:bg-rose-950/20 font-bold border-t border-neutral-200 dark:border-neutral-700 text-neutral-800 dark:text-neutral-200">
                  <tr className="border-b border-neutral-200/60 dark:border-neutral-700/60">
                    <td colSpan={4} className="py-2.5 px-3 text-left">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span>총 지출 합계 ({mergedExpenses.length}건)</span>
                        {refundTotal > 0 && (
                          <span className="text-[11px] font-normal text-neutral-500 dark:text-neutral-400 font-sans">
                            (일반지출 {formatWithCommas(regularExpenseTotal)}원 + 환불/매출조정 {formatWithCommas(refundTotal)}원)
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-right text-rose-600 dark:text-rose-400 font-extrabold text-sm whitespace-nowrap">
                      {formatWithCommas(totalExpense)}원
                    </td>
                    <td></td>
                  </tr>
                  <tr className="bg-emerald-50/50 dark:bg-emerald-950/20">
                    <td colSpan={4} className="py-3 px-3 text-left">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-extrabold text-neutral-900 dark:text-white text-sm">순수익</span>
                        <span className="text-[11px] font-normal text-neutral-500 dark:text-neutral-400">
                          (납부 수임료 {formatWithCommas(effectivePaidFee)}원 - 총 지출 {formatWithCommas(totalExpense)}원)
                        </span>
                      </div>
                    </td>
                    <td className={cn(
                      "py-3 px-3 text-right font-black text-sm sm:text-base whitespace-nowrap",
                      netProfit >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"
                    )}>
                      {formatWithCommas(netProfit)}원
                    </td>
                    <td></td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
