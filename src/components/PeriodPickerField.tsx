import React from 'react';
import DatePicker, { registerLocale } from 'react-datepicker';
import { ko } from 'date-fns/locale';
import { Calendar } from 'lucide-react';
import { format } from 'date-fns';
import { parseDate, cn } from '../lib/utils';

try {
  registerLocale('ko', ko);
} catch {
  // Locale might already be registered
}

export function parsePeriodString(periodStr?: string | null): { start: Date | null; end: Date | null } {
  if (!periodStr || typeof periodStr !== 'string') {
    return { start: null, end: null };
  }
  const cleanStr = periodStr.trim();
  if (!cleanStr) return { start: null, end: null };

  let startPart = '';
  let endPart = '';

  if (cleanStr.includes('~')) {
    const parts = cleanStr.split('~');
    startPart = parts[0]?.trim() || '';
    endPart = parts[1]?.trim() || '';
  } else if (cleanStr.includes(' - ')) {
    const parts = cleanStr.split(/\s+-\s+/);
    startPart = parts[0]?.trim() || '';
    endPart = parts[1]?.trim() || '';
  } else {
    startPart = cleanStr;
  }

  const startDate = parseDate(startPart);
  const endDate = endPart && endPart !== '현재' && endPart !== '재직중' ? parseDate(endPart) : null;

  return { start: startDate, end: endDate };
}

export function formatPeriodString(start: Date | null, end: Date | null): string {
  const startStr = start ? format(start, 'yyyy-MM-dd') : '';
  const endStr = end ? format(end, 'yyyy-MM-dd') : '';

  if (!startStr && !endStr) return '';
  if (startStr && !endStr) return `${startStr} ~ `;
  if (!startStr && endStr) return ` ~ ${endStr}`;
  return `${startStr} ~ ${endStr}`;
}

interface PeriodPickerFieldProps {
  id?: string;
  value?: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  startPlaceholder?: string;
  endPlaceholder?: string;
  compact?: boolean;
  className?: string;
}

export const PeriodPickerField: React.FC<PeriodPickerFieldProps> = ({
  id,
  value = '',
  onChange,
  disabled = false,
  startPlaceholder = '시작일자',
  endPlaceholder = '종료일자',
  compact = false,
  className
}) => {
  const { start, end } = parsePeriodString(value);

  const handleStartChange = (newDate: Date | null) => {
    const nextVal = formatPeriodString(newDate, end);
    onChange(nextVal);
  };

  const handleEndChange = (newDate: Date | null) => {
    const nextVal = formatPeriodString(start, newDate);
    onChange(nextVal);
  };

  return (
    <div id={id} className={cn("flex items-center gap-1.5 w-full", className)}>
      {/* 시작일자 피커 (반) */}
      <div className="relative flex-1 min-w-0">
        <Calendar
          className={cn(
            "absolute top-1/2 -translate-y-1/2 text-neutral-400 z-10 pointer-events-none",
            compact ? "left-2" : "left-2.5"
          )}
          size={compact ? 13 : 15}
        />
        <DatePicker
          disabled={disabled}
          selected={start}
          onChange={handleStartChange}
          dateFormat="yyyy-MM-dd"
          locale="ko"
          placeholderText={startPlaceholder}
          showYearDropdown
          showMonthDropdown
          dropdownMode="select"
          yearDropdownItemNumber={15}
          scrollableYearDropdown
          className={cn(
            "w-full bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg text-neutral-800 dark:text-neutral-100 focus:ring-2 focus:ring-blue-500 focus:outline-none period-picker-input",
            compact ? "py-1.5 pl-7 pr-1 text-xs period-picker-input-compact" : "py-2.5 pl-8 pr-2 text-sm"
          )}
        />
      </div>

      {/* 구분자 ~ */}
      <span className="text-neutral-400 dark:text-neutral-500 font-semibold shrink-0 select-none text-xs px-0.5">
        ~
      </span>

      {/* 종료일자 피커 (반) */}
      <div className="relative flex-1 min-w-0">
        <Calendar
          className={cn(
            "absolute top-1/2 -translate-y-1/2 text-neutral-400 z-10 pointer-events-none",
            compact ? "left-2" : "left-2.5"
          )}
          size={compact ? 13 : 15}
        />
        <DatePicker
          disabled={disabled}
          selected={end}
          onChange={handleEndChange}
          dateFormat="yyyy-MM-dd"
          locale="ko"
          placeholderText={endPlaceholder}
          showYearDropdown
          showMonthDropdown
          dropdownMode="select"
          yearDropdownItemNumber={15}
          scrollableYearDropdown
          className={cn(
            "w-full bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg text-neutral-800 dark:text-neutral-100 focus:ring-2 focus:ring-blue-500 focus:outline-none period-picker-input",
            compact ? "py-1.5 pl-7 pr-1 text-xs period-picker-input-compact" : "py-2.5 pl-8 pr-2 text-sm"
          )}
        />
      </div>
    </div>
  );
};

export default PeriodPickerField;
