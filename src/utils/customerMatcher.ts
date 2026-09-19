import { Customer } from '../types';
import { normalizeBirthDate, normalizeName } from '../lib/utils';

export interface CustomerMatchCandidate {
  customerId?: string | null;
  name?: string | null;
  nameKor?: string | null;
  registrationNumber?: string | null;
  passportNumber?: string | null;
  birthDate?: string | null;
  contact?: string | null;
  email?: string | null;
}

/**
 * Strips all non-alphanumeric characters and converts to uppercase
 */
export function cleanAlphaNum(val: string | null | undefined): string {
  if (!val) return '';
  return val.replace(/[^0-9a-zA-Z]/g, '').toUpperCase();
}

/**
 * Strips all non-digit characters
 */
export function cleanDigits(val: string | null | undefined): string {
  if (!val) return '';
  return val.replace(/[^0-9]/g, '');
}

/**
 * Strips all whitespace and special symbols for loose name matching
 */
export function compactName(name: string | null | undefined): string {
  if (!name) return '';
  return normalizeName(name).replace(/[^0-9A-Z가-힣]/g, '');
}

/**
 * Normalizes phone numbers for comparison (handles +82, leading zeros, hyphens).
 */
export function normalizeContactDigits(contact: string | null | undefined): string {
  const digits = cleanDigits(contact);
  if (!digits) return '';
  // Convert Korea country code: 821012345678 -> 01012345678
  if (digits.startsWith('82') && digits.length >= 10) {
    return '0' + digits.slice(2);
  }
  // If 10 digits starting with 10 (e.g. 1012345678), add leading 0 -> 01012345678
  if (digits.length === 10 && digits.startsWith('10')) {
    return '0' + digits;
  }
  return digits;
}

/**
 * Checks whether two contact numbers represent the same phone number
 */
export function isContactEquivalent(c1: string | null | undefined, c2: string | null | undefined): boolean {
  if (!c1 || !c2) return false;
  const d1 = normalizeContactDigits(c1);
  const d2 = normalizeContactDigits(c2);
  if (!d1 || !d2) return false;
  if (d1 === d2) return true;

  // If both have at least 8 digits and the last 8 digits match (standard Korean subscriber digits)
  if (d1.length >= 8 && d2.length >= 8 && d1.slice(-8) === d2.slice(-8)) {
    return true;
  }
  return false;
}

/**
 * Checks whether any of the candidate names match any of the target customer names.
 * Supports English name, Korean name (nameKor), swapped word orders, and single word token matches.
 */
export function isNameEquivalent(
  candName?: string | null,
  candNameKor?: string | null,
  targetName?: string | null,
  targetNameKor?: string | null,
  targetNormalizedName?: string | null
): boolean {
  const candList = [candName, candNameKor].filter(Boolean) as string[];
  const targetList = [targetName, targetNameKor, targetNormalizedName].filter(Boolean) as string[];

  if (candList.length === 0 || targetList.length === 0) return false;

  for (const cand of candList) {
    const candNorm = normalizeName(cand).trim();
    const candComp = compactName(cand);
    if (!candComp) continue;

    for (const target of targetList) {
      const targetNorm = normalizeName(target).trim();
      const targetComp = compactName(target);
      if (!targetComp) continue;

      // 1. Direct compact or normalized match (works for Korean and English alike)
      if (candComp === targetComp || candNorm === targetNorm) {
        return true;
      }

      // 2. Word order swap match (for English multi-word names, e.g. "PREM KHATRI" vs "KHATRI PREM")
      const candWords = candNorm.split(' ').filter(Boolean);
      const targetWords = targetNorm.split(' ').filter(Boolean);
      if (candWords.length > 1 && candWords.length === targetWords.length) {
        const sortedCand = [...candWords].sort().join(' ');
        const sortedTarget = [...targetWords].sort().join(' ');
        if (sortedCand === sortedTarget) return true;
      }

      // 3. Substring word match (English multi-word names or Korean 2+ char word match)
      if (candWords.length === 1 && targetWords.length > 1 && (candComp.length >= 3 || (candComp.length >= 2 && /[가-힣]/.test(candComp)))) {
        if (targetWords.includes(candWords[0])) {
          return true;
        }
      }
      if (targetWords.length === 1 && candWords.length > 1 && (targetComp.length >= 3 || (targetComp.length >= 2 && /[가-힣]/.test(targetComp)))) {
        if (candWords.includes(targetWords[0])) {
          return true;
        }
      }

      // 4. Exact word containment across multi-word names (e.g. "ZHANG SAN (장산)")
      if (candWords.length > 1 && targetWords.length > 1) {
        const allCandInTarget = candWords.every(w => targetWords.includes(w));
        const allTargetInCand = targetWords.every(w => candWords.includes(w));
        if (allCandInTarget || allTargetInCand) {
          return true;
        }
      }
    }
  }

  return false;
}

/**
 * Searches a list of existing customers to find all matching customers.
 * Supports English name or Korean name + contact matching.
 */
export function findAllMatchingCustomers(
  candidate: CustomerMatchCandidate,
  customerList: Customer[]
): Customer[] {
  if (!customerList || customerList.length === 0) return [];

  // 1. Direct ID Match
  if (candidate.customerId) {
    const byId = customerList.find(c => c.id === candidate.customerId);
    if (byId) return [byId];
  }

  const cleanCandRegNo = cleanAlphaNum(candidate.registrationNumber);
  const cleanCandPassport = cleanAlphaNum(candidate.passportNumber);
  const cleanCandContact = normalizeContactDigits(candidate.contact);
  const candBirth = normalizeBirthDate(candidate.birthDate);
  const hasCandName = !!(compactName(candidate.name) || compactName(candidate.nameKor));

  // 2. Foreigner / Resident Registration Number (Highest confidence, unique in Korea)
  if (cleanCandRegNo && cleanCandRegNo.length >= 7) {
    const matches = customerList.filter(c => {
      const cReg = cleanAlphaNum(c.registrationNumber);
      return cReg && cReg.length >= 7 && cReg === cleanCandRegNo;
    });
    if (matches.length > 0) return matches;
  }

  // 3. Passport Number Match (Very high confidence)
  if (cleanCandPassport && cleanCandPassport.length >= 6) {
    const matches = customerList.filter(c => {
      const cPass = cleanAlphaNum(c.passportNumber);
      return cPass && cPass.length >= 6 && cPass === cleanCandPassport;
    });
    if (matches.length > 0) return matches;
  }

  // 4. Name (English OR Korean) + Contact Match (High confidence)
  if (hasCandName && cleanCandContact && cleanCandContact.length >= 8) {
    const matches = customerList.filter(c => {
      if (!isContactEquivalent(c.contact, candidate.contact)) return false;

      return isNameEquivalent(
        candidate.name,
        candidate.nameKor,
        c.name,
        c.nameKor,
        c.normalizedName
      );
    });
    if (matches.length > 0) return matches;
  }

  // 5. Name (English OR Korean) + BirthDate Match (High confidence)
  if (hasCandName && candBirth) {
    const matches = customerList.filter(c => {
      const cBirth = normalizeBirthDate(c.birthDate);
      if (!cBirth || cBirth !== candBirth) return false;

      return isNameEquivalent(
        candidate.name,
        candidate.nameKor,
        c.name,
        c.nameKor,
        c.normalizedName
      );
    });
    if (matches.length > 0) return matches;
  }

  // 6. Mobile Number Match (at least 8 digits) when names match or candidate name is unassigned
  if (cleanCandContact && cleanCandContact.length >= 8) {
    const matches = customerList.filter(c => {
      if (!isContactEquivalent(c.contact, candidate.contact)) return false;

      if (!hasCandName) return true;
      return isNameEquivalent(
        candidate.name,
        candidate.nameKor,
        c.name,
        c.nameKor,
        c.normalizedName
      );
    });
    if (matches.length > 0) return matches;
  }

  return [];
}

/**
 * Searches a list of existing customers to find a matching customer.
 * Prevents creating duplicate customer cards during task registration or job seeker registration.
 */
export function findExistingCustomer(
  candidate: CustomerMatchCandidate,
  customerList: Customer[]
): Customer | null {
  const matches = findAllMatchingCustomers(candidate, customerList);
  return matches.length > 0 ? matches[0] : null;
}

/**
 * Helper to merge incoming field updates into an existing customer object,
 * preserving existing non-empty values unless a newer non-empty value is provided.
 */
export function mergeCustomerPayload(
  existingCustomer: Partial<Customer> | null | undefined,
  incomingData: Partial<Customer>
): Record<string, any> {
  const getMergedValue = (newVal: any, existingVal: any) => {
    if (newVal === undefined || newVal === null || String(newVal).trim() === '') {
      return existingVal !== undefined && existingVal !== null ? existingVal : '';
    }
    return newVal;
  };

  const existing = existingCustomer || {};

  return {
    name: getMergedValue(incomingData.name, existing.name),
    nameKor: getMergedValue(incomingData.nameKor, existing.nameKor),
    normalizedName: normalizeName(getMergedValue(incomingData.name, existing.name)),
    type: incomingData.type || existing.type || 'foreigner',
    contact: getMergedValue(incomingData.contact, existing.contact),
    email: getMergedValue(incomingData.email, existing.email),
    birthDate: getMergedValue(incomingData.birthDate, existing.birthDate),
    gender: getMergedValue(incomingData.gender, existing.gender || 'male'),
    registrationNumber: getMergedValue(incomingData.registrationNumber, existing.registrationNumber),
    passportNumber: getMergedValue(incomingData.passportNumber, existing.passportNumber),
    passportIssueDate: getMergedValue(incomingData.passportIssueDate, existing.passportIssueDate),
    passportExpiryDate: getMergedValue(incomingData.passportExpiryDate, existing.passportExpiryDate),
    visaType: getMergedValue(incomingData.visaType, existing.visaType),
    visaExpiryDate: getMergedValue(incomingData.visaExpiryDate, existing.visaExpiryDate),
    stayStartDate: getMergedValue(incomingData.stayStartDate, existing.stayStartDate),
    address: getMergedValue(incomingData.address, existing.address),
    zipCode: getMergedValue(incomingData.zipCode, existing.zipCode),
    detailedAddress: getMergedValue(incomingData.detailedAddress, existing.detailedAddress),
    bankName: getMergedValue(incomingData.bankName, existing.bankName),
    accountNumber: getMergedValue(incomingData.accountNumber, existing.accountNumber),
    nationality: getMergedValue(incomingData.nationality, existing.nationality),
    job: getMergedValue(incomingData.job, existing.job),
    annualIncome: getMergedValue(incomingData.annualIncome, existing.annualIncome),
    isJobSeeker: incomingData.isJobSeeker !== undefined ? incomingData.isJobSeeker : (existing.isJobSeeker || false),
    schoolStatus: getMergedValue(incomingData.schoolStatus, existing.schoolStatus || 'none'),
    schoolType: getMergedValue(incomingData.schoolType, existing.schoolType || 'accredited'),
    workplace: getMergedValue(incomingData.workplace, existing.workplace),
    residenceProvider: incomingData.residenceProvider !== undefined ? incomingData.residenceProvider : (existing.residenceProvider || null),
    identityGuarantor: incomingData.identityGuarantor !== undefined ? incomingData.identityGuarantor : (existing.identityGuarantor || null),
    updatedAt: new Date().toISOString()
  };
}
