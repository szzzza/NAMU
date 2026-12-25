export const DEFAULT_2027_E_APPLICATION_HOLIDAYS: readonly string[] = [
  '2027-01-01',
  '2027-02-06',
  '2027-02-07',
  '2027-02-08',
  '2027-02-09',
  '2027-03-01',
  '2027-05-01',
  '2027-05-03',
  '2027-05-05',
  '2027-05-13',
  '2027-06-06',
  '2027-07-17',
  '2027-07-19',
  '2027-08-15',
  '2027-08-16',
  '2027-09-14',
  '2027-09-15',
  '2027-09-16',
  '2027-10-03',
  '2027-10-04',
  '2027-10-09',
  '2027-10-11',
  '2027-12-25',
  '2027-12-27',
] as const;

export const DEFAULT_E_APPLICATION_HOLIDAYS_BY_YEAR: Record<string, string[]> = {
  '2027': [...DEFAULT_2027_E_APPLICATION_HOLIDAYS],
};

export const E_APPLICATION_ONLY_TOOLTIP =
  '고령자·격오지·첨부서류 과다 등 관할기관장이 인정하면 방문 접수 가능';

export type FiveDayWeekdayLabel = '월' | '화' | '수' | '목' | '금';

export interface FiveDayWeekdayInfo {
  /** 1 = Mon, 2 = Tue, 3 = Wed, 4 = Thu, 5 = Fri */
  weekday: 1 | 2 | 3 | 4 | 5;
  label: FiveDayWeekdayLabel;
}

export interface EApplicationScheduleResult {
  targetWeekday: 1 | 2 | 3 | 4 | 5;
  weekdayLabel: FiveDayWeekdayLabel;
  /** YYYY-MM-DD in Asia/Seoul */
  date: string;
  /** MM/DD(요) e.g. 12/29(화), 01/08(금) */
  formattedDate: string;
  isToday: boolean;
  /** 'open_now' when today & 07:00~22:00 KST, 'before_open' when today & <07:00 KST, else 'future' */
  todayStatus: 'open_now' | 'before_open' | 'future';
  /** True when the result date's year has no registered holiday list */
  needsHolidayCheck: boolean;
}

const WEEKDAY_LABELS_ALL = ['일', '월', '화', '수', '목', '금', '토'] as const;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Extracts applicant birth year from task birth date first,
 * falling back to the first two digits of the foreign registration number.
 */
export function extractApplicantBirthYear(
  customerBirthDate?: string | null,
  registrationNumber?: string | null
): number | null {
  const rawBirth = String(customerBirthDate || '').trim();
  if (rawBirth) {
    // 4-digit year first (e.g., 1987-05-12, 1987. 05. 12, 19870512, 1987/05/12)
    const fourDigitMatch = rawBirth.match(/(?:^|[^\d])((?:19|20)\d{2})(?:[^\d]|$)/);
    if (fourDigitMatch) {
      return Number(fourDigitMatch[1]);
    }
    const digitsOnly = rawBirth.replace(/[^\d]/g, '');
    if (digitsOnly.length >= 8) {
      const yyyy = Number(digitsOnly.slice(0, 4));
      if (yyyy >= 1900 && yyyy <= 2099) return yyyy;
    }
    if (digitsOnly.length === 6) {
      const yy = Number(digitsOnly.slice(0, 2));
      return yy <= 30 ? 2000 + yy : 1900 + yy;
    }
  }

  const rawReg = String(registrationNumber || '').trim();
  if (rawReg) {
    const digits = rawReg.replace(/[^\d]/g, '');
    if (digits.length >= 2) {
      const yy = Number(digits.slice(0, 2));
      const seventh = digits.length >= 7 ? digits[6] : '';
      if (seventh === '3' || seventh === '4' || seventh === '7' || seventh === '8') {
        return 2000 + yy;
      }
      if (seventh === '9' || seventh === '0') {
        return 1800 + yy;
      }
      if (seventh === '1' || seventh === '2' || seventh === '5' || seventh === '6') {
        return 1900 + yy;
      }
      return yy <= 30 ? 2000 + yy : 1900 + yy;
    }
  }

  return null;
}

/**
 * Maps birth year last digit to HiKorea 5-day rotation weekday:
 * Mon 1·6, Tue 2·7, Wed 3·8, Thu 4·9, Fri 5·0.
 */
export function getBirthYear5DayWeekday(birthYear: number): FiveDayWeekdayInfo {
  const digit = Math.abs(Math.trunc(birthYear)) % 10;
  switch (digit) {
    case 1:
    case 6:
      return { weekday: 1, label: '월' };
    case 2:
    case 7:
      return { weekday: 2, label: '화' };
    case 3:
    case 8:
      return { weekday: 3, label: '수' };
    case 4:
    case 9:
      return { weekday: 4, label: '목' };
    case 5:
    case 0:
    default:
      return { weekday: 5, label: '금' };
  }
}

function getSeoulDateTimeParts(now: Date): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
} {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const parts = formatter.formatToParts(now);
  const getNum = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value || '0');
  const rawHour = getNum('hour');
  return {
    year: getNum('year'),
    month: getNum('month'),
    day: getNum('day'),
    hour: rawHour === 24 ? 0 : rawHour,
    minute: getNum('minute'),
  };
}

function formatUtcDateIso(utcMs: number): string {
  const d = new Date(utcMs);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function formatHolidayDateWithWeekday(dateStr: string): string {
  const match = String(dateStr || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return dateStr;
  const d = new Date(
    Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  );
  const dow = WEEKDAY_LABELS_ALL[d.getUTCDay()];
  return `${dateStr} (${dow})`;
}

/**
 * Pure date calculation function for HiKorea birth-year 5-day e-application schedule.
 * - Uses Asia/Seoul timezone.
 * - Application window is weekday 07:00~22:00.
 * - If today is the target weekday and before 22:00 KST, starts at today; otherwise next matching weekday.
 * - If the candidate date is a public/temporary holiday, skips that week to next week's matching weekday.
 * - Marks `needsHolidayCheck` when the final date's year has no holiday list in `holidaysByYear`.
 */
export function calculateNextEApplicationDate(params: {
  birthYear: number;
  now?: Date;
  holidaysByYear?: Record<string, string[]>;
}): EApplicationScheduleResult {
  const now = params.now ?? new Date();
  const holidaysByYear =
    params.holidaysByYear ?? DEFAULT_E_APPLICATION_HOLIDAYS_BY_YEAR;

  const { weekday: targetWeekday, label: weekdayLabel } =
    getBirthYear5DayWeekday(params.birthYear);

  const seoul = getSeoulDateTimeParts(now);
  const todayUtcMs = Date.UTC(seoul.year, seoul.month - 1, seoul.day);
  const todayDateStr = formatUtcDateIso(todayUtcMs);
  const todayDow = new Date(todayUtcMs).getUTCDay(); // 0=Sun..6=Sat

  const isBeforeClosing = seoul.hour < 22;

  let offsetDays: number;
  if (todayDow === targetWeekday && isBeforeClosing) {
    offsetDays = 0;
  } else {
    const diff = (targetWeekday - todayDow + 7) % 7;
    offsetDays = diff === 0 ? 7 : diff;
  }

  let candidateUtcMs = todayUtcMs + offsetDays * DAY_MS;

  // Build lookup sets per year for O(1) holiday checks
  const holidaySetsByYear = new Map<string, Set<string>>();
  for (const [yearKey, dates] of Object.entries(holidaysByYear)) {
    holidaySetsByYear.set(yearKey, new Set(dates));
  }

  // Skip weeks whose target weekday falls on a holiday (bounded loop for safety)
  for (let i = 0; i < 60; i += 1) {
    const candidateStr = formatUtcDateIso(candidateUtcMs);
    const candidateYear = candidateStr.slice(0, 4);
    const yearSet = holidaySetsByYear.get(candidateYear);
    if (yearSet && yearSet.has(candidateStr)) {
      candidateUtcMs += 7 * DAY_MS;
      continue;
    }
    break;
  }

  const finalDate = new Date(candidateUtcMs);
  const finalDateStr = formatUtcDateIso(candidateUtcMs);
  const finalYearStr = String(finalDate.getUTCFullYear());
  const mm = String(finalDate.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(finalDate.getUTCDate()).padStart(2, '0');

  const isToday = finalDateStr === todayDateStr;
  let todayStatus: 'open_now' | 'before_open' | 'future' = 'future';
  if (isToday) {
    todayStatus = seoul.hour >= 7 && seoul.hour < 22 ? 'open_now' : 'before_open';
  }

  const needsHolidayCheck = !holidaySetsByYear.has(finalYearStr);

  return {
    targetWeekday,
    weekdayLabel,
    date: finalDateStr,
    formattedDate: `${mm}/${dd}(${weekdayLabel})`,
    isToday,
    todayStatus,
    needsHolidayCheck,
  };
}
