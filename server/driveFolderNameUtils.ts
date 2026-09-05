/**
 * Shared Google Drive folder name builders for Customer and Job Seeker folders.
 * Used consistently across server.ts (Preview dev server) and api/ serverless functions (Vercel).
 */

export interface CustomerFolderInputData {
  name?: string;
  customerName?: string;
  nameKor?: string;
  koreanName?: string;
  nameKo?: string;
  nameEng?: string;
  englishName?: string;
  nameEn?: string;
  passportName?: string;
  contact?: string;
  phone?: string;
  phoneNumber?: string;
  tel?: string;
  mobile?: string;
  [key: string]: any;
}

/**
 * Normalizes phone numbers to a clean digit string (e.g. "01012345678").
 * Strips +82 country code, spaces, hyphens, parentheses, and non-digit characters.
 */
export function normalizeContactNumber(contact?: string): string {
  if (!contact) return '';
  let cleaned = contact.trim();
  // Strip +82 or 82 at the beginning if followed by mobile prefix
  cleaned = cleaned.replace(/^\+?82[- ]?/, '0');
  // Remove non-digit characters
  cleaned = cleaned.replace(/\D/g, '');
  if (cleaned.startsWith('10') && cleaned.length === 10) {
    cleaned = '0' + cleaned;
  }
  return cleaned;
}

/**
 * Extracts and normalizes English name, Korean name, and Contact number from input data.
 */
export function parseCustomerNameAndContact(data: CustomerFolderInputData) {
  let eng = (
    data.nameEng ||
    data.englishName ||
    data.nameEn ||
    data.passportName ||
    ''
  ).trim();

  let kor = (
    data.nameKor ||
    data.koreanName ||
    data.nameKo ||
    ''
  ).trim();

  const rawContact = (
    data.contact ||
    data.phone ||
    data.phoneNumber ||
    data.tel ||
    data.mobile ||
    ''
  ).trim();

  const normalizedContact = normalizeContactNumber(rawContact);

  const fallbackName = (data.name || data.customerName || '').trim();

  if (fallbackName) {
    const parenMatch = fallbackName.match(/^(.*?)\s*[\(\[\{（〔]([^\)\]\}）〕]+)[\)\]\}）〕]\s*(.*)$/);
    if (parenMatch) {
      const part1 = (parenMatch[1] + " " + parenMatch[3]).trim();
      const part2 = parenMatch[2].trim();

      const isPart1Kor = /[가-힣]/.test(part1);
      const isPart2Kor = /[가-힣]/.test(part2);
      const isPart1Eng = /[a-zA-Z]/.test(part1);
      const isPart2Eng = /[a-zA-Z]/.test(part2);

      if (isPart1Eng && isPart2Kor) {
        if (!eng) eng = part1;
        if (!kor) kor = part2;
      } else if (isPart2Eng && isPart1Kor) {
        if (!eng) eng = part2;
        if (!kor) kor = part1;
      } else {
        if (!eng && isPart1Eng) eng = part1;
        if (!kor && isPart2Kor) kor = part2;
        if (!eng && isPart2Eng) eng = part2;
        if (!kor && isPart1Kor) kor = part1;
      }
    } else if (fallbackName.includes('_')) {
      const parts = fallbackName.split('_').map((p) => p.trim());
      parts.forEach((p) => {
        if (/[a-zA-Z]/.test(p) && !eng) eng = p;
        else if (/[가-힣]/.test(p) && !kor) kor = p;
      });
    } else {
      const isKor = /[가-힣]/.test(fallbackName);
      const isEng = /[a-zA-Z]/.test(fallbackName);
      if (isKor && !kor) {
        kor = fallbackName;
      } else if (isEng && !eng) {
        eng = fallbackName;
      }
    }
  }

  if (eng && /[가-힣]/.test(eng) && !kor) {
    kor = eng;
    eng = '';
  }
  if (kor && /[a-zA-Z]/.test(kor) && !eng) {
    eng = kor;
    kor = '';
  }

  return {
    eng: eng.trim(),
    kor: kor.trim(),
    contact: normalizedContact
  };
}

/**
 * Rules for Customer Folder Name:
 * 1) English name + Korean name present -> EnglishName_KoreanName (e.g. "KHATRI PREM BAHADUR_프램")
 * 2) Korean name only -> KoreanName (e.g. "프램")
 * 3) English name only -> EnglishName (e.g. "KHATRI PREM BAHADUR")
 * 4) Neither present -> Contact (digits normalized, e.g. "01012345678")
 */
export function buildCustomerFolderName(data: CustomerFolderInputData): string {
  const { eng, kor, contact } = parseCustomerNameAndContact(data);

  if (eng && kor) {
    return `${eng}_${kor}`;
  }
  if (kor) {
    return kor;
  }
  if (eng) {
    return eng;
  }
  if (contact) {
    return contact;
  }

  return '고객';
}

/**
 * Rules for Job Seeker Folder Name (inside Customer Folder):
 * Format: ManagementNo_RepresentativeName (e.g. "260715-101_KHATRI PREM BAHADUR")
 * Representative Name Priority:
 * 1. English Name
 * 2. Korean Name
 * 3. Contact (normalized digits)
 */
export function buildJobSeekerFolderName(
  managementNo: string,
  data: CustomerFolderInputData
): string {
  const { eng, kor, contact } = parseCustomerNameAndContact(data);
  const cleanMgmtNo = (managementNo || '').trim();

  const repName = eng || kor || contact || '구직자';

  if (cleanMgmtNo) {
    return `${cleanMgmtNo}_${repName}`;
  }
  return repName;
}
