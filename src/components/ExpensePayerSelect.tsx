import React, { useMemo } from 'react';
import { ExpensePayerType } from '../types/finance';
import {
  ExpensePayerUser,
  buildExpensePayerOptions,
  decodeExpensePayerValue,
  encodeExpensePayerValue,
} from '../services/expensePayerService';
import { cn } from '../lib/utils';

interface ExpensePayerSelectProps {
  users: ExpensePayerUser[];
  expensePayerType?: ExpensePayerType | '' | null;
  expensePayerId?: string | null;
  expensePayerName?: string | null;
  onChange: (next: {
    expensePayerType: ExpensePayerType | '';
    expensePayerId: string;
    expensePayerName: string;
  }) => void;
  disabled?: boolean;
  required?: boolean;
  className?: string;
  compact?: boolean;
  ariaLabel?: string;
}

export function ExpensePayerSelect({
  users,
  expensePayerType,
  expensePayerId,
  expensePayerName,
  onChange,
  disabled = false,
  required = false,
  className,
  compact = false,
  ariaLabel = '비용 부담자 선택',
}: ExpensePayerSelectProps) {
  const options = useMemo(
    () =>
      buildExpensePayerOptions(users, {
        expensePayerType,
        expensePayerId,
        expensePayerName,
      }),
    [users, expensePayerType, expensePayerId, expensePayerName]
  );

  const selectedValue = encodeExpensePayerValue(expensePayerType, expensePayerId);

  return (
    <select
      aria-label={ariaLabel}
      disabled={disabled}
      required={required}
      value={selectedValue}
      onChange={(e) => {
        const decoded = decodeExpensePayerValue(e.target.value, users, expensePayerName);
        onChange(decoded);
      }}
      className={cn(
        compact
          ? 'w-full text-xs px-2.5 py-2 bg-white dark:bg-neutral-800 border border-rose-200 dark:border-rose-900/60 rounded-xl outline-none focus:ring-2 focus:ring-rose-500 text-neutral-800 dark:text-neutral-200 disabled:opacity-70'
          : 'w-full p-2.5 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-xs dark:text-white focus:outline-none focus:ring-2 focus:ring-rose-500 disabled:opacity-70',
        !selectedValue && 'text-neutral-500 dark:text-neutral-400',
        className
      )}
    >
      {options.map((opt) => (
        <option key={opt.value || '__empty__'} value={opt.value}>
          {opt.label}
        </option>
      ))}
    </select>
  );
}
