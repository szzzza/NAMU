import React from 'react';
import DatePicker, { registerLocale } from 'react-datepicker';
import { ko } from 'date-fns/locale';
import { format } from 'date-fns';
import { PhoneCall, Calendar as CalendarIcon, Clock, Check, X } from 'lucide-react';
import { cn, parseDate } from '../lib/utils';

try {
  registerLocale('ko', ko);
} catch {
  // Locale might already be registered
}

export interface ContactScheduleSectionProps {
  lastContactAt?: string;
  nextContactDate?: string;
  isContactRequired?: boolean;
  onLastContactChange: (value: string) => void;
  onNextContactDateChange: (value: string) => void;
  onContactRequiredChange: (value: boolean) => void;
  isReadOnly?: boolean;
  asSubSection?: boolean;
  className?: string;
}

export function parseDateTime(dateTimeStr?: string | null): Date | null {
  if (!dateTimeStr || !dateTimeStr.trim()) return null;
  const s = dateTimeStr.trim();
  // Support YYYY-MM-DD HH:mm, ISO string, or plain date
  const normalized = s.includes('T') ? s : s.replace(' ', 'T');
  const d = new Date(normalized);
  if (isNaN(d.getTime())) {
    return parseDate(s);
  }
  return d;
}

export function calculateContactDDay(dateStr?: string | null): number | null {
  if (!dateStr || !dateStr.trim()) return null;
  const target = parseDateTime(dateStr);
  if (!target) return null;
  target.setHours(0, 0, 0, 0);

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const diffMs = target.getTime() - today.getTime();
  return Math.round(diffMs / (1000 * 60 * 60 * 24));
}

export const ContactScheduleSection: React.FC<ContactScheduleSectionProps> = ({
  lastContactAt,
  nextContactDate,
  isContactRequired = false,
  onLastContactChange,
  onNextContactDateChange,
  onContactRequiredChange,
  isReadOnly = false,
  asSubSection = false,
  className,
}) => {
  const lastContactDateObj = parseDateTime(lastContactAt);
  const nextContactDateObj = parseDateTime(nextContactDate);
  const dDay = calculateContactDDay(nextContactDate);

  const handleSetCurrentTime = () => {
    if (isReadOnly) return;
    const nowStr = format(new Date(), 'yyyy-MM-dd HH:mm');
    onLastContactChange(nowStr);
  };

  const handleNextContactChange = (date: Date | null) => {
    if (isReadOnly) return;
    if (date) {
      const formatted = format(date, 'yyyy-MM-dd HH:mm');
      onNextContactDateChange(formatted);
      // Automatically check the contact required checkbox
      onContactRequiredChange(true);
    } else {
      onNextContactDateChange('');
      onContactRequiredChange(false);
    }
  };

  return (
    <div
      className={cn(
        "p-4 rounded-2xl border transition-all duration-200",
        isContactRequired
          ? "bg-amber-50/50 dark:bg-amber-950/20 border-amber-200 dark:border-amber-800/60 shadow-xs"
          : "bg-neutral-50/70 dark:bg-neutral-800/40 border-neutral-200 dark:border-neutral-700/80",
        className
      )}
    >
      <div className="flex items-center justify-between mb-3 pb-2 border-b border-neutral-200/80 dark:border-neutral-700/60">
        <div className="flex items-center gap-2">
          <PhoneCall size={asSubSection ? 14 : 17} className={isContactRequired ? "text-amber-600 dark:text-amber-400" : "text-neutral-500 dark:text-neutral-400"} />
          {asSubSection ? (
            <h5 className="text-xs font-bold text-neutral-700 dark:text-neutral-200 flex items-center gap-1.5">
              연락 관리
            </h5>
          ) : (
            <h4 className="text-sm font-bold text-neutral-800 dark:text-white flex items-center gap-1.5">
              연락 관리
            </h4>
          )}
          <span className="text-[11px] text-neutral-400 dark:text-neutral-500 font-medium hidden sm:inline">
            (최근 연락 기록 및 다음 연락 예정일시)
          </span>
        </div>

        {/* D-Day badge when contact date is scheduled */}
        {nextContactDate && (
          <div className="flex items-center gap-1.5">
            <span
              className={cn(
                "px-2.5 py-0.5 rounded-full text-xs font-bold font-mono shadow-xs",
                dDay !== null && dDay <= 0
                  ? "bg-rose-100 text-rose-700 dark:bg-rose-950/80 dark:text-rose-300 border border-rose-300 dark:border-rose-800"
                  : dDay === 1
                  ? "bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300 border border-amber-300 dark:border-amber-700 animate-pulse"
                  : "bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300 border border-blue-200 dark:border-blue-800"
              )}
            >
              {dDay === null
                ? ''
                : dDay < 0
                ? `D+${Math.abs(dDay)} (지연)`
                : dDay === 0
                ? 'D-Day (오늘)'
                : dDay === 1
                ? 'D-1 (내일 연락 요망)'
                : `D-${dDay}`}
            </span>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Left: 마지막 연락일시 */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label className="text-xs font-bold text-neutral-700 dark:text-neutral-300 flex items-center gap-1.5">
              <Clock size={13} className="text-neutral-400" />
              마지막 연락일시
            </label>
            {!isReadOnly && (
              <button
                type="button"
                onClick={handleSetCurrentTime}
                className="text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:text-blue-700 hover:bg-blue-50 dark:hover:bg-blue-950/40 px-2 py-0.5 rounded-md transition-colors cursor-pointer border border-blue-200/70 dark:border-blue-800/60"
                title="현재 날짜 및 시간으로 입력"
              >
                지금 입력
              </button>
            )}
          </div>

          <div className="relative flex items-center">
            {isReadOnly ? (
              <div className="w-full bg-neutral-100 dark:bg-neutral-800/70 border border-neutral-200 dark:border-neutral-700 rounded-xl px-3 py-2 text-sm text-neutral-700 dark:text-neutral-300 font-mono">
                {lastContactAt || '기록 없음'}
              </div>
            ) : (
              <div className="relative w-full flex items-center">
                <DatePicker
                  selected={lastContactDateObj}
                  onChange={(date: Date | null) => {
                    onLastContactChange(date ? format(date, 'yyyy-MM-dd HH:mm') : '');
                  }}
                  showTimeSelect
                  timeFormat="HH:mm"
                  timeIntervals={10}
                  timeCaption="시간"
                  dateFormat="yyyy-MM-dd HH:mm"
                  locale="ko"
                  placeholderText="연락일시 선택"
                  className="w-full bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl px-3 py-2 text-sm text-neutral-800 dark:text-white outline-none focus:ring-2 focus:ring-blue-500 shadow-xs font-mono"
                />
                {lastContactAt && (
                  <button
                    type="button"
                    onClick={() => onLastContactChange('')}
                    className="absolute right-2.5 p-1 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 transition-colors cursor-pointer"
                    title="초기화"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Right: 연락 예정일시 + UI에 맞는 작은 노랑체크박스 */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label className="text-xs font-bold text-neutral-700 dark:text-neutral-300 flex items-center gap-1.5">
              <CalendarIcon size={13} className="text-amber-500" />
              연락 예정일시
            </label>

            {/* 오른쪽 작은 노랑체크박스 (텍스트 삭제, UI에 맞는 컴팩트 체크박스) */}
            <label
              title={isContactRequired ? "연락 요망 알림 활성화됨" : "연락 요망 알림 설정"}
              className={cn(
                "relative flex items-center justify-center cursor-pointer select-none group transition-transform active:scale-95",
                isReadOnly && "pointer-events-none opacity-60"
              )}
            >
              <input
                type="checkbox"
                disabled={isReadOnly}
                checked={Boolean(isContactRequired)}
                onChange={(e) => onContactRequiredChange(e.target.checked)}
                className="sr-only"
              />
              <div
                className={cn(
                  "w-4 h-4 rounded-[4px] flex items-center justify-center transition-all duration-150 shadow-2xs",
                  isContactRequired
                    ? "bg-amber-400 dark:bg-amber-500 border border-amber-500 dark:border-amber-400 text-white"
                    : "border border-neutral-300 dark:border-neutral-600 bg-white dark:bg-neutral-800 group-hover:border-amber-400 dark:group-hover:border-amber-500"
                )}
              >
                {isContactRequired && (
                  <Check size={11} strokeWidth={3.5} className="text-white drop-shadow-xs" />
                )}
              </div>
            </label>
          </div>

          <div className="relative flex items-center">
            {isReadOnly ? (
              <div className="w-full bg-neutral-100 dark:bg-neutral-800/70 border border-neutral-200 dark:border-neutral-700 rounded-xl px-3 py-2 text-sm text-neutral-700 dark:text-neutral-300 font-mono flex items-center justify-between">
                <span>{nextContactDate || '예정일시 없음'}</span>
                {isContactRequired && (
                  <span className="text-[11px] font-bold text-amber-600 dark:text-amber-400">
                    [알림 설정됨]
                  </span>
                )}
              </div>
            ) : (
              <div className="relative w-full flex items-center">
                <DatePicker
                  selected={nextContactDateObj}
                  onChange={handleNextContactChange}
                  showTimeSelect
                  timeFormat="HH:mm"
                  timeIntervals={10}
                  timeCaption="시간"
                  dateFormat="yyyy-MM-dd HH:mm"
                  locale="ko"
                  placeholderText="연락 예정일시 선택"
                  className={cn(
                    "w-full bg-white dark:bg-neutral-800 border rounded-xl px-3 py-2 text-sm text-neutral-800 dark:text-white outline-none focus:ring-2 focus:ring-blue-500 shadow-xs font-mono",
                    isContactRequired
                      ? "border-amber-300 dark:border-amber-700/80 bg-amber-50/20"
                      : "border-neutral-200 dark:border-neutral-700"
                  )}
                />
                {nextContactDate && (
                  <button
                    type="button"
                    onClick={() => {
                      onNextContactDateChange('');
                      onContactRequiredChange(false);
                    }}
                    className="absolute right-2.5 p-1 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 transition-colors cursor-pointer"
                    title="초기화"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default ContactScheduleSection;
