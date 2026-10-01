import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { VisaType } from '../types';

export function formatVisaInfoModal(visa: VisaType) {
  let content = '';
  if (visa.activityScope) content += `#### 활동범위\n${visa.activityScope}\n\n`;
  if (visa.applicablePersons) content += `#### 해당자\n${visa.applicablePersons}\n\n`;
  if (visa.description) content += `#### 체류자격 설명\n${visa.description}`;
  return content.trim();
}

export function formatVisaCardContent(visa: VisaType) {
  let content = '';
  if (visa.activityScope) content += `**[활동범위]**\n${visa.activityScope}\n\n`;
  if (visa.applicablePersons) content += `**[해당자]**\n${visa.applicablePersons}`;
  return content.trim();
}

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function getSafeImageUrl(url?: string | null): string {
  if (!url) return '';
  const trimmed = url.trim();
  if (!trimmed) return '';

  // Convert old format or any embedded drive URL to use our proxy
  const match = trimmed.match(/[\?&]id=([^&]+)/) || trimmed.match(/\/d\/([^/]+)/);
  if (trimmed.includes('drive.google.com') && match) {
    return `/api/drive-action?action=GET_IMAGE&fileId=${match[1]}`;
  }
  if (trimmed.startsWith('/api/drive-image/')) {
    const fileId = trimmed.replace('/api/drive-image/', '').split('?')[0];
    return `/api/drive-action?action=GET_IMAGE&fileId=${fileId}`;
  }
  // If raw Google Drive file ID (e.g., 20+ alphanumeric chars without http/slashes)
  if (!trimmed.startsWith('http') && !trimmed.startsWith('/') && !trimmed.startsWith('data:') && trimmed.length >= 15) {
    return `/api/drive-action?action=GET_IMAGE&fileId=${trimmed}`;
  }
  return trimmed;
}

export function escapeMarkdownLists(text: string) {
  if (!text) return '';
  return text
    .replace(/\r\n/g, '\n')
    .replace(/\n(?=\n)/g, '\n&nbsp;')
    .replace(/^[ ]+/gm, (match) => '\u00A0'.repeat(match.length))
    .replace(/  +/g, (match) => '\u00A0'.repeat(match.length - 1) + ' ')
    .replace(/^([\s\u00A0]*)([-*+])(\s+)/gm, '$1\\$2$3')
    .replace(/^([\s\u00A0]*)(\d+)(\.)(\s+)/gm, '$1$2\\$3$4')
    .replace(/^([\s\u00A0]*)(\d+)(\))(\s*)/gm, '$1$2\\$3$4')
    .replace(/^([\s\u00A0]*)(-{2,})(\s*)$/gm, '$1\\$2$3');
}

export function buildHierarchy<T extends { id: string; groupId?: string; requiredIfGroupId?: string; text: string }>(items: T[]): T[] {
  if (!items || items.length === 0) return [];
  
  const groups = new Map();
  const groupOrder: string[] = [];
  
  for (const item of items) {
    const key = item.groupId || item.id;
    if (!groups.has(key)) {
      groups.set(key, {
        key,
        items: [],
        requiredIfGroupId: item.requiredIfGroupId,
        texts: new Set()
      });
      groupOrder.push(key);
    }
    const g = groups.get(key);
    g.items.push(item);
    g.texts.add(item.text);
  }

  const childrenMap = new Map();
  const rootKeys = new Set(groupOrder);

  for (const [key, g] of Array.from(groups.entries())) {
    if (g.requiredIfGroupId) {
      let foundParent = null;
      for (const [pKey, pG] of Array.from(groups.entries())) {
        if (pKey === key) continue;
        if (g.requiredIfGroupId === pKey || pG.texts.has(g.requiredIfGroupId)) {
          foundParent = pKey;
          break;
        }
      }
      
      if (foundParent) {
        if (!childrenMap.has(foundParent)) childrenMap.set(foundParent, new Set());
        childrenMap.get(foundParent).add(key);
        rootKeys.delete(key);
      }
    }
  }

  const result: T[] = [];
  const added = new Set();

  function addGroup(key: string) {
    if (added.has(key)) return;
    added.add(key);
    const g = groups.get(key);
    result.push(...g.items);
    
    if (childrenMap.has(key)) {
      const children = Array.from(childrenMap.get(key));
      children.sort((a: any, b: any) => groupOrder.indexOf(a) - groupOrder.indexOf(b));
      for (const childKey of children) {
        addGroup(childKey as string);
      }
    }
  }

  for (const key of groupOrder) {
    if (rootKeys.has(key)) {
      addGroup(key);
    }
  }

  for (const key of groupOrder) {
    if (!added.has(key)) {
      addGroup(key);
    }
  }

  return result;
}

export function stripMarkdown(text: string) {
  if (!text) return '';
  return text
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/(\*|_)(.*?)\1/g, '$2')
    .replace(/(~~)(.*?)\1/g, '$2')
    .replace(/(`)(.*?)\1/g, '$2')
    .replace(/!\[.*?\]\(.*?\)/g, '[이미지]')
    .replace(/\[(.*?)\]\(.*?\)/g, '$1')
    .replace(/```[\s\S]*?```/g, '[코드]')
    .replace(/^>\s+/gm, '')
    .replace(/^[\s\u00A0]*[-+*]\s+/gm, '')
    .replace(/^[\s\u00A0]*\d+\.\s+/gm, '');
}

export function formatCurrency(amount: number) {
  return new Intl.NumberFormat('ko-KR', { style: 'currency', currency: 'KRW' }).format(amount);
}

export function formatKoreanMoneyUnit(amount: number): string {
  if (!amount || isNaN(amount) || amount <= 0) return '';
  
  const uk = Math.floor(amount / 100000000); // 억
  const man = Math.floor((amount % 100000000) / 10000); // 만
  const remainder = amount % 10000; // 1만 미만

  const parts: string[] = [];
  if (uk > 0) {
    parts.push(`${uk.toLocaleString()}억`);
  }
  if (man > 0) {
    parts.push(`${man.toLocaleString()}만`);
  }
  if (remainder > 0) {
    parts.push(`${remainder.toLocaleString()}`);
  }
  
  if (parts.length === 0) return '0원';
  return parts.join(' ') + '원';
}

export function parseDate(dateStr: string | null | undefined): Date | null {
  if (!dateStr || String(dateStr).trim() === '') return null;
  const s = String(dateStr).trim();
  if (/^\d{8}$/.test(s)) {
    const y = parseInt(s.substring(0, 4), 10);
    const m = parseInt(s.substring(4, 6), 10) - 1;
    const d = parseInt(s.substring(6, 8), 10);
    return new Date(y, m, d);
  }
  const normalized = s.replace(/\s+/g, '').replace(/\.$/, '').replace(/[./]/g, '-');
  const d = new Date(normalized);
  if (isNaN(d.getTime())) return null;
  return d;
}

export function formatDate(date: any) {
  if (!date) return '-';
  try {
    let d = date;
    if (typeof date?.toDate === 'function') {
      d = date.toDate();
    } else if (typeof date === 'string') {
      const s = date.trim();
      if (!s) return '-';
      if (/^\d{8}$/.test(s)) {
        return `${s.substring(0, 4)}.${s.substring(4, 6)}.${s.substring(6, 8)}`;
      }
      const match = s.replace(/\s+/g, '').replace(/\.$/, '').match(/^(\d{4})[./-](\d{1,2})[./-](\d{1,2})/);
      if (match) {
        const y = match[1];
        const m = match[2].padStart(2, '0');
        const day = match[3].padStart(2, '0');
        return `${y}.${m}.${day}`;
      }
      d = new Date(s.replace(/\s+/g, '').replace(/\.$/, '').replace(/[./]/g, '-'));
    } else if (typeof date === 'number') {
      d = new Date(date);
    } else if (!(date instanceof Date)) {
      d = new Date(date);
    }
    if (isNaN(d.getTime())) return '-';
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}.${month}.${day}`;
  } catch (e) {
    return '-';
  }
}

export function formatDateTime(date: any) {
  if (!date) return '-';
  try {
    let d = date;
    if (typeof date?.toDate === 'function') {
      d = date.toDate();
    } else if (typeof date === 'string' || typeof date === 'number') {
      d = new Date(date);
    } else if (!(date instanceof Date)) {
      d = new Date(date);
    }
    if (isNaN(d.getTime())) return '-';
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const hours = String(d.getHours()).padStart(2, '0');
    const minutes = String(d.getMinutes()).padStart(2, '0');
    return `${year}.${month}.${day} ${hours}:${minutes}`;
  } catch (e) {
    return '-';
  }
}

export function numberToKorean(num: number): string {
  if (num === undefined || num === null || isNaN(num)) return '';
  if (num === 0) return '0원';

  const isNegative = num < 0;
  let n = Math.abs(num);
  const units = ['', '만', '억', '조'];
  const result = [];
  let unitIdx = 0;

  while (n > 0) {
    const chunk = n % 10000;
    if (chunk > 0) {
      result.unshift(`${chunk.toLocaleString()}${units[unitIdx]}`);
    }
    n = Math.floor(n / 10000);
    unitIdx++;
  }

  const prefix = isNegative ? '-' : '';
  const text = result.join(' ');
  return text ? `${prefix}${text}원` : '0원';
}

export function formatPhoneNumber(value: string) {
  if (!value) return value;
  const phoneNumber = value.replace(/[^\d]/g, '');
  const len = phoneNumber.length;
  
  if (len < 3) return phoneNumber;
  
  // Seoul landline (02-XXX-XXXX or 02-XXXX-XXXX)
  if (phoneNumber.startsWith('02')) {
    if (len < 3) return phoneNumber;
    if (len < 6) return `${phoneNumber.slice(0, 2)}-${phoneNumber.slice(2)}`;
    if (len < 10) return `${phoneNumber.slice(0, 2)}-${phoneNumber.slice(2, 5)}-${phoneNumber.slice(5)}`;
    return `${phoneNumber.slice(0, 2)}-${phoneNumber.slice(2, 6)}-${phoneNumber.slice(6, 10)}`;
  }
  
  // Mobile or other area codes (010-XXX-XXXX or 010-XXXX-XXXX)
  if (len < 4) return phoneNumber;
  if (len < 7) return `${phoneNumber.slice(0, 3)}-${phoneNumber.slice(3)}`;
  if (len < 11) return `${phoneNumber.slice(0, 3)}-${phoneNumber.slice(3, 6)}-${phoneNumber.slice(6)}`;
  return `${phoneNumber.slice(0, 3)}-${phoneNumber.slice(3, 7)}-${phoneNumber.slice(7, 11)}`;
}

export function formatRegistrationNumber(value: string) {
  if (!value) return value;
  const regNum = value.replace(/[^\d]/g, '');
  const len = regNum.length;
  if (len < 7) return regNum;
  return `${regNum.slice(0, 6)}-${regNum.slice(6, 13)}`;
}

export function normalizeName(name: string): string {
  if (!name) return "";
  return name
    .toUpperCase()
    .replace(/[^A-Z0-9가-힣\s]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeBirthDate(dateStr: string | null | undefined): string {
  if (!dateStr) return "";
  
  // If it already matches YYYY-MM-DD and is valid, return it
  const match = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (match) {
    const [, y, m, d] = match;
    const year = parseInt(y, 10);
    const month = parseInt(m, 10);
    const day = parseInt(d, 10);
    if (year >= 1900 && year <= 2100 && month >= 1 && month <= 12) {
      const daysInMonth = new Date(year, month, 0).getDate();
      if (day >= 1 && day <= daysInMonth) {
        return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      }
    }
  }

  const digits = dateStr.replace(/\D/g, "");
  if (digits.length === 6 || digits.length === 13) {
    // 6-digit (YYMMDD) or 13-digit registration number handling
    const yy = parseInt(digits.slice(0, 2), 10);
    const month = parseInt(digits.slice(2, 4), 10);
    const day = parseInt(digits.slice(4, 6), 10);
    
    // 00부터 올해까지는 20nn, 그 외에는 19nn
    const currentYear = new Date().getFullYear();
    const currentYY = currentYear % 100;
    const year = (yy >= 0 && yy <= currentYY) ? 2000 + yy : 1900 + yy;
    
    if (month >= 1 && month <= 12) {
      const daysInMonth = new Date(year, month, 0).getDate();
      if (day >= 1 && day <= daysInMonth) {
        return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      }
    }
  } else if (digits.length === 8) {
    // 8-digit (YYYYMMDD) handling
    const year = parseInt(digits.slice(0, 4), 10);
    const month = parseInt(digits.slice(4, 6), 10);
    const day = parseInt(digits.slice(6, 8), 10);
    if (year >= 1900 && year <= 2100 && month >= 1 && month <= 12) {
      const daysInMonth = new Date(year, month, 0).getDate();
      if (day >= 1 && day <= daysInMonth) {
        return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      }
    }
  }
  
  return "";
}

export function maskContact(contact: string | null | undefined): string {
  if (!contact) return "";
  const cleaned = contact.trim();
  if (cleaned.length < 4) return cleaned;
  
  if (cleaned.includes("-")) {
    const parts = cleaned.split("-");
    if (parts.length >= 2) {
      parts[1] = "*".repeat(parts[1].length);
      return parts.join("-");
    }
  }
  
  const len = cleaned.length;
  const start = Math.floor(len / 3);
  const end = Math.floor((len * 2) / 3);
  return cleaned.slice(0, start) + "*".repeat(end - start) + cleaned.slice(end);
}

export function getKSTFormattedDateTime(): string {
  const now = new Date();
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Seoul",
    year: "2-digit",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  const parts = formatter.formatToParts(now);
  const partMap = Object.fromEntries(parts.map(p => [p.type, p.value]));
  
  const yy = partMap.year || "26";
  const mm = partMap.month || "01";
  const dd = partMap.day || "01";
  const hh = partMap.hour || "00";
  const min = partMap.minute || "00";
  const ss = partMap.second || "00";
  return `${yy}${mm}${dd}_${hh}${min}${ss}`;
}




export function findNationalityByMrzCode(code: string | null | undefined, nationalityOptions: any[]) {
  if (!code) return null;
  const normalizedCode = String(code).trim().toUpperCase();
  // Valid MRZ / ICAO codes are exactly three uppercase letters
  if (!/^[A-Z]{3}$/.test(normalizedCode)) return null;

  const matches = (nationalityOptions || []).filter((n) => n && n.mrzCode && n.mrzCode.trim().toUpperCase() === normalizedCode);
  if (matches.length > 1) {
    console.warn("Ambiguous MRZ configuration: multiple nationalities have code " + normalizedCode);
    return null;
  }
  return matches[0] || null;
}

export function findNationalitiesByMrzCode(code: string | null | undefined, nationalityOptions: any[]) {
  if (!code) return [];
  const normalizedCode = String(code).trim().toUpperCase();
  // Valid MRZ / ICAO codes are exactly three uppercase letters
  if (!/^[A-Z]{3}$/.test(normalizedCode)) return [];

  const matches = (nationalityOptions || []).filter((n) => n && n.mrzCode && n.mrzCode.trim().toUpperCase() === normalizedCode);
  // Return all matches sorted deterministically by name
  return [...matches].sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
}

export function resolveGenderFromMrz(mrzSex: string | null | undefined): "male" | "female" | null {
  if (!mrzSex) return null;
  const normalized = String(mrzSex).trim().toLowerCase();
  
  if (normalized === "m" || normalized === "male") {
    return "male";
  }
  if (normalized === "f" || normalized === "female") {
    return "female";
  }
  return null;
}

/**
 * Returns the customer display name with Korean priority:
 * 1. task.customerNameKor
 * 2. linked customer.nameKor
 * 3. task.customerName (English or primary name)
 */
export function getTaskCustomerDisplayName(
  task: { customerName?: string; customerNameKor?: string; customerId?: string } | null | undefined,
  customers?: { id: string; name?: string; nameKor?: string }[]
): string {
  if (!task) return '';
  const kor = (task.customerNameKor || '').trim();
  if (kor) return kor;

  if (task.customerId && customers && customers.length > 0) {
    const cust = customers.find(c => c.id === task.customerId);
    if (cust?.nameKor && cust.nameKor.trim()) {
      return cust.nameKor.trim();
    }
  }

  return (task.customerName || '').trim();
}

/**
 * Returns the display name for a customer or job seeker with Korean priority:
 * 1. nameKor
 * 2. name (English / primary)
 */
export function getCustomerDisplayName(
  item: { name?: string; nameKor?: string } | null | undefined
): string {
  if (!item) return '';
  const kor = (item.nameKor || '').trim();
  if (kor) return kor;
  return (item.name || '').trim();
}

/**
 * Returns formatted dual name display: Primary Korean, Secondary English in parentheses (if distinct)
 */
export function getCustomerFullDisplayName(
  item: { name?: string; nameKor?: string } | null | undefined
): { primary: string; secondary?: string } {
  if (!item) return { primary: '' };
  const kor = (item.nameKor || '').trim();
  const eng = (item.name || '').trim();
  if (kor && eng && kor !== eng) return { primary: kor, secondary: eng };
  return { primary: kor || eng || '' };
}

/**
 * Recursively removes keys with `undefined` values from an object or array before Firestore storage.
 * Behavior:
 * - undefined fields are stripped
 * - null is preserved
 * - empty strings (""), 0, false are preserved
 * - Arrays are traversed recursively
 * - Date, Firestore Timestamp, FieldValue, or other non-plain class instances are preserved without mutation
 */
export function removeUndefinedDeep<T>(obj: T): T {
  if (obj === null || obj === undefined) {
    return obj;
  }

  if (typeof obj !== 'object') {
    return obj;
  }

  if (obj instanceof Date) {
    return obj;
  }

  if (Array.isArray(obj)) {
    return obj.map((item) => removeUndefinedDeep(item)) as unknown as T;
  }

  const proto = Object.getPrototypeOf(obj);
  const isPlainObject = proto === Object.prototype || proto === null;
  if (!isPlainObject) {
    return obj;
  }

  const cleaned: Record<string, any> = {};
  for (const [key, val] of Object.entries(obj as Record<string, any>)) {
    if (val !== undefined) {
      cleaned[key] = removeUndefinedDeep(val);
    }
  }

  return cleaned as T;
}

/**
 * Checks whether a given date (string in any format, Date, Timestamp, or number)
 * falls within the specified year-month string (e.g. '2026-08' or '2026-09').
 * Robustly handles:
 * - 'YYYY-MM-DD'
 * - 'YYYY. MM. DD.' / 'YYYY.MM.DD' / 'YYYY. M. D.'
 * - 'YYYY/MM/DD'
 * - ISO string with timezone '2026-09-16T12:38:30.572Z'
 * - Date object / Firestore Timestamp / epoch ms
 */
export function isDateInMonth(val: any, targetMonthStr: string): boolean {
  if (!val || !targetMonthStr) return false;
  const parts = targetMonthStr.trim().split('-');
  if (parts.length < 2) return false;
  const tYear = parseInt(parts[0], 10);
  const tMonth = parseInt(parts[1], 10);
  if (isNaN(tYear) || isNaN(tMonth)) return false;

  if (typeof val === 'string') {
    const s = val.trim();
    if (!s) return false;
    // Fast path: exact prefix match for YYYY-MM
    if (s.startsWith(targetMonthStr.trim())) return true;

    // Match YYYY.MM or YYYY-MM or YYYY/MM with flexible separators & spaces
    const match = s.match(/^(\d{4})[.\-/]\s*(\d{1,2})/);
    if (match) {
      const y = parseInt(match[1], 10);
      const m = parseInt(match[2], 10);
      return y === tYear && m === tMonth;
    }

    // Try parsing as standard Date
    const d = new Date(s);
    if (!isNaN(d.getTime())) {
      return d.getFullYear() === tYear && (d.getMonth() + 1) === tMonth;
    }
  } else if (val instanceof Date) {
    if (isNaN(val.getTime())) return false;
    return val.getFullYear() === tYear && (val.getMonth() + 1) === tMonth;
  } else if (typeof val?.toDate === 'function') {
    const d = val.toDate();
    if (d instanceof Date && !isNaN(d.getTime())) {
      return d.getFullYear() === tYear && (d.getMonth() + 1) === tMonth;
    }
  } else if (typeof val === 'number') {
    const d = new Date(val);
    if (!isNaN(d.getTime())) {
      return d.getFullYear() === tYear && (d.getMonth() + 1) === tMonth;
    }
  }
  return false;
}

/**
 * Parses any flexible date string or object into a timestamp number (ms),
 * or returns 0 if unparseable. Useful for chronological sorting.
 */
export function parseDateToTime(val: any): number {
  if (!val) return 0;
  if (typeof val === 'number') return val;
  if (val instanceof Date) return isNaN(val.getTime()) ? 0 : val.getTime();
  if (typeof val?.toDate === 'function') {
    const d = val.toDate();
    return d instanceof Date && !isNaN(d.getTime()) ? d.getTime() : 0;
  }
  if (typeof val === 'string') {
    const s = val.trim();
    if (!s) return 0;
    // Check YYYY.MM.DD or YYYY-MM-DD
    const match = s.match(/^(\d{4})[.\-/]\s*(\d{1,2})[.\-/]\s*(\d{1,2})/);
    if (match) {
      const y = parseInt(match[1], 10);
      const m = parseInt(match[2], 10) - 1;
      const d = parseInt(match[3], 10);
      return new Date(y, m, d).getTime();
    }
    const d = new Date(s);
    return isNaN(d.getTime()) ? 0 : d.getTime();
  }
  return 0;
}

/**
 * Formats a monetary amount into a clean compact Korean unit
 * - 4,900,000 => '490만원'
 * - 2,100,000 => '210만원'
 * - 2,102,000 => '210.2만원'
 * - 500,000 => '50만원'
 */
export function formatCompactKoreanMoney(amount: number): string {
  if (!amount || amount === 0) return '0원';
  const isNegative = amount < 0;
  const absAmount = Math.abs(amount);

  if (absAmount < 10000) {
    return `${isNegative ? '-' : ''}${absAmount.toLocaleString('ko-KR')}원`;
  }

  const man = absAmount / 10000;

  if (absAmount >= 100000000) {
    const eok = Math.floor(absAmount / 100000000);
    const remainderMan = (absAmount % 100000000) / 10000;
    if (remainderMan === 0) {
      return `${isNegative ? '-' : ''}${eok.toLocaleString('ko-KR')}억원`;
    }
    const formattedRemainder = Number(remainderMan.toFixed(1)).toLocaleString('ko-KR');
    return `${isNegative ? '-' : ''}${eok.toLocaleString('ko-KR')}억 ${formattedRemainder}만원`;
  }

  const formattedMan = Number(man.toFixed(1)).toLocaleString('ko-KR');
  return `${isNegative ? '-' : ''}${formattedMan}만원`;
}

/**
 * Formats a monetary amount into a floored Korean unit string with original currency in parentheses:
 * - 454,523 => '45만 4500원(454,523원)' (floored to 100s: 454,500 => 45만 4500원)
 * - 70,000 => '7만원(70,000원)'
 * - 0 => '0원(0원)'
 */
export function formatSettlementMoneyWithFloor(amount: number): string {
  if (!amount || isNaN(amount) || amount === 0) {
    return '0원(0원)';
  }
  const isNegative = amount < 0;
  const rawAbsInt = Math.round(Math.abs(amount));
  const flooredAbs = Math.floor(rawAbsInt / 100) * 100;
  
  let koreanText = '';
  if (flooredAbs === 0) {
    koreanText = '0원';
  } else if (flooredAbs < 10000) {
    koreanText = `${flooredAbs.toLocaleString('ko-KR')}원`;
  } else if (flooredAbs < 100000000) {
    const man = Math.floor(flooredAbs / 10000);
    const rem = flooredAbs % 10000;
    if (rem === 0) {
      koreanText = `${man.toLocaleString('ko-KR')}만원`;
    } else {
      koreanText = `${man.toLocaleString('ko-KR')}만 ${rem.toLocaleString('ko-KR')}원`;
    }
  } else {
    const eok = Math.floor(flooredAbs / 100000000);
    const afterEok = flooredAbs % 100000000;
    const man = Math.floor(afterEok / 10000);
    const rem = afterEok % 10000;
    const parts: string[] = [`${eok.toLocaleString('ko-KR')}억`];
    if (man > 0) parts.push(`${man.toLocaleString('ko-KR')}만`);
    if (rem > 0) parts.push(`${rem.toLocaleString('ko-KR')}원`);
    else parts[parts.length - 1] += '원';
    koreanText = parts.join(' ');
  }

  const sign = isNegative ? '-' : '';
  const rawWon = `${sign}${rawAbsInt.toLocaleString('ko-KR')}원`;
  return `${sign}${koreanText}(${rawWon})`;
}

