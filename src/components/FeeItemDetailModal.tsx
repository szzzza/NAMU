import React, { useEffect, useState } from "react";
import { X, Loader2, AlertCircle } from "lucide-react";
import { ExpensePayerSelect } from "./ExpensePayerSelect";
import { ExpensePayerUser } from "../services/expensePayerService";
import { ExpensePayerType } from "../types/finance";
import { cn } from "../lib/utils";

export interface FeeItemDetailValue {
  counterparty: string;
  expensePayerType: ExpensePayerType | "";
  expensePayerId: string;
  expensePayerName: string;
  paymentMethod: "bank_transfer" | "card" | "cash" | "other";
  bankAccount: string;
  memo: string;
}

export interface FeeItemForDetailModal {
  id: string;
  label?: string;
  amount?: number;
  date?: string;
  feeType?: "INCOME" | "RECEIVABLE" | "EXPENSE" | "REFUND" | string;
  counterparty?: string;
  expensePayerType?: ExpensePayerType | "" | null;
  expensePayerId?: string | null;
  expensePayerName?: string | null;
  paymentMethod?: string;
  bankAccount?: string;
  memo?: string;
}

interface FeeItemDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  item: FeeItemForDetailModal | null;
  staff: ExpensePayerUser[];
  canEditFee: boolean;
  isSaving?: boolean;
  onSave: (values: FeeItemDetailValue) => Promise<void> | void;
}

const normalizePaymentMethodOption = (
  val?: string,
): "bank_transfer" | "card" | "cash" | "other" => {
  if (val === "card" || val === "cash" || val === "other" || val === "bank_transfer") {
    return val;
  }
  return "bank_transfer";
};

export const FeeItemDetailModal: React.FC<FeeItemDetailModalProps> = ({
  isOpen,
  onClose,
  item,
  staff,
  canEditFee,
  isSaving = false,
  onSave,
}) => {
  const [counterparty, setCounterparty] = useState("");
  const [expensePayerType, setExpensePayerType] = useState<ExpensePayerType | "">("");
  const [expensePayerId, setExpensePayerId] = useState("");
  const [expensePayerName, setExpensePayerName] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<
    "bank_transfer" | "card" | "cash" | "other"
  >("bank_transfer");
  const [bankAccount, setBankAccount] = useState("");
  const [memo, setMemo] = useState("");
  const [payerError, setPayerError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !item) return;
    setCounterparty(item.counterparty || "");
    setExpensePayerType((item.expensePayerType as ExpensePayerType | "") || "");
    setExpensePayerId(item.expensePayerId || "");
    setExpensePayerName(item.expensePayerName || "");
    setPaymentMethod(normalizePaymentMethodOption(item.paymentMethod));
    setBankAccount(item.bankAccount || "");
    setMemo(item.memo || "");
    setPayerError(null);
  }, [isOpen, item]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isSaving) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [isOpen, isSaving, onClose]);

  if (!isOpen || !item) return null;

  const isExpense = item.feeType === "EXPENSE";
  const isReceivable = item.feeType === "RECEIVABLE";
  const isRefund = item.feeType === "REFUND";
  const isOutflow = isExpense || isRefund;

  const badgeLabel = isExpense
    ? "지출/정산"
    : isReceivable
      ? "미수금"
      : isRefund
        ? "환불"
        : "수임료";

  const badgeStyle = isExpense
    ? "bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800"
    : isReceivable
      ? "bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800"
      : isRefund
        ? "bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800"
        : "bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border-blue-200 dark:border-blue-800";

  const formattedAmount = `${Number(item.amount || 0).toLocaleString("ko-KR")}원`;
  const formattedDate = item.date ? item.date : "일자 미지정";
  const itemTitle = (item.label || "").trim() || "항목 미선택";

  const handleConfirmSave = async () => {
    if (!canEditFee || isSaving) return;

    if (isExpense) {
      if (!expensePayerType) {
        setPayerError("비용 부담자를 선택해주세요.");
        return;
      }
      if (expensePayerType === "EMPLOYEE" && !expensePayerId) {
        setPayerError("비용 부담 사원을 선택해주세요.");
        return;
      }
    }

    setPayerError(null);
    await onSave({
      counterparty: counterparty.trim(),
      expensePayerType,
      expensePayerId: expensePayerType === "EMPLOYEE" ? expensePayerId : "",
      expensePayerName: expensePayerType === "EMPLOYEE" ? expensePayerName : "",
      paymentMethod,
      bankAccount: bankAccount.trim(),
      memo: memo.trim(),
    });
  };

  return (
    <div
      className="fixed inset-0 z-[115] flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSaving) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${badgeLabel} ${itemTitle} 상세 정보`}
        className="w-full max-w-md bg-white dark:bg-neutral-900 rounded-3xl border border-neutral-200 dark:border-neutral-800 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-5 border-b border-neutral-100 dark:border-neutral-800 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span
                className={cn(
                  "text-[10px] px-2 py-0.5 rounded-md border font-bold shrink-0",
                  badgeStyle,
                )}
              >
                {badgeLabel}
              </span>
              <h3 className="text-base font-bold text-neutral-900 dark:text-white truncate">
                {itemTitle} 상세 정보
              </h3>
            </div>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
              {formattedAmount} · {formattedDate}
            </p>
          </div>
          <button
            type="button"
            disabled={isSaving}
            onClick={onClose}
            className="p-1.5 rounded-xl text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors disabled:opacity-50"
            aria-label="닫기"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="px-6 py-5 space-y-4 max-h-[70vh] overflow-y-auto">
          {/* 1. 거래처 / 사용처 또는 고객 / 입금자명 */}
          <div>
            <label className="block text-xs font-bold text-neutral-500 dark:text-neutral-400 mb-1.5">
              {isOutflow ? "거래처 / 사용처" : "고객 / 입금자명"}
            </label>
            <input
              type="text"
              disabled={!canEditFee || isSaving}
              value={counterparty}
              onChange={(e) => setCounterparty(e.target.value)}
              placeholder={
                isOutflow
                  ? "예: 다이소, 출입국관리사무소, 교보문고"
                  : "예: 홍길동, (주)나무"
              }
              className="w-full px-3.5 py-2.5 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl text-xs text-neutral-900 dark:text-white placeholder:text-neutral-400 dark:placeholder:text-neutral-500 outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-70"
            />
          </div>

          {/* 2. 비용 부담자 * (EXPENSE 전용) */}
          {isExpense && (
            <div>
              <label className="block text-xs font-bold text-neutral-500 dark:text-neutral-400 mb-1.5">
                비용 부담자 <span className="text-rose-500">*</span>
              </label>
              <div
                className={cn(
                  "rounded-xl transition-all",
                  payerError && "ring-2 ring-red-500",
                )}
              >
                <ExpensePayerSelect
                  users={staff}
                  disabled={!canEditFee || isSaving}
                  expensePayerType={expensePayerType}
                  expensePayerId={expensePayerId}
                  expensePayerName={expensePayerName}
                  className={cn(
                    "bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl px-3.5 py-2.5",
                    payerError && "focus:ring-red-500",
                  )}
                  onChange={(next) => {
                    setExpensePayerType(next.expensePayerType);
                    setExpensePayerId(next.expensePayerId);
                    setExpensePayerName(next.expensePayerName);
                    if (
                      next.expensePayerType &&
                      (next.expensePayerType !== "EMPLOYEE" || next.expensePayerId)
                    ) {
                      setPayerError(null);
                    }
                  }}
                />
              </div>
              {payerError ? (
                <p className="mt-1.5 text-[11px] font-bold text-red-500 flex items-center gap-1">
                  <AlertCircle size={12} />
                  {payerError}
                </p>
              ) : (
                <p className="mt-1.5 text-[11px] text-neutral-400 dark:text-neutral-500">
                  사원 선택 시 해당 사원의 개인지출 환급 정산에 고유 ID 기준으로 자동 집계됩니다.
                </p>
              )}
            </div>
          )}

          {/* 3. 결제수단 */}
          <div>
            <label className="block text-xs font-bold text-neutral-500 dark:text-neutral-400 mb-1.5">
              결제수단
            </label>
            <select
              disabled={!canEditFee || isSaving}
              value={paymentMethod}
              onChange={(e) =>
                setPaymentMethod(
                  normalizePaymentMethodOption(e.target.value),
                )
              }
              className="w-full px-3.5 py-2.5 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl text-xs text-neutral-900 dark:text-white outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-70"
            >
              <option value="bank_transfer">계좌이체</option>
              <option value="card">신용/체크카드</option>
              <option value="cash">현금</option>
              <option value="other">기타</option>
            </select>
          </div>

          {/* 4. 계좌 / 카드정보 (선택) */}
          <div>
            <label className="block text-xs font-bold text-neutral-500 dark:text-neutral-400 mb-1.5">
              계좌 / 카드정보 <span className="font-normal">(선택)</span>
            </label>
            <input
              type="text"
              disabled={!canEditFee || isSaving}
              value={bankAccount}
              onChange={(e) => setBankAccount(e.target.value)}
              placeholder="예: 신한은행, 법인카드"
              className="w-full px-3.5 py-2.5 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl text-xs text-neutral-900 dark:text-white placeholder:text-neutral-400 dark:placeholder:text-neutral-500 outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-70"
            />
          </div>

          {/* 5. 메모 / 비고 */}
          <div>
            <label className="block text-xs font-bold text-neutral-500 dark:text-neutral-400 mb-1.5">
              메모 / 비고
            </label>
            <textarea
              rows={3}
              disabled={!canEditFee || isSaving}
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              placeholder="상세 메모나 비고를 입력하세요."
              className="w-full px-3.5 py-2.5 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl text-xs text-neutral-900 dark:text-white placeholder:text-neutral-400 dark:placeholder:text-neutral-500 outline-none focus:ring-2 focus:ring-blue-500 resize-none disabled:opacity-70"
            />
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-neutral-100 dark:border-neutral-800 flex items-center justify-end gap-2">
          {canEditFee ? (
            <>
              <button
                type="button"
                disabled={isSaving}
                onClick={onClose}
                className="px-4 py-2.5 rounded-xl text-xs font-bold bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors disabled:opacity-50"
              >
                취소
              </button>
              <button
                type="button"
                disabled={isSaving}
                onClick={handleConfirmSave}
                className="px-5 py-2.5 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white transition-colors inline-flex items-center gap-1.5 disabled:opacity-60"
              >
                {isSaving && <Loader2 size={14} className="animate-spin" />}
                저장
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2.5 rounded-xl text-xs font-bold bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-200 hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors"
            >
              닫기
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
