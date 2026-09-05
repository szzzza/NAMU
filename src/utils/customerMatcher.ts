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
 * Searches a list of existing customers to find a matching customer.
 * Prevents creating duplicate customer cards during task registration or job seeker registration.
 */
export function findExistingCustomer(
  candidate: CustomerMatchCandidate,
  customerList: Customer[]
): Customer | null {
  if (!customerList || customerList.length === 0) return null;

  // 1. Direct ID Match
  if (candidate.customerId) {
    const byId = customerList.find(c => c.id === candidate.customerId);
    if (byId) return byId;
  }

  const cleanCandRegNo = cleanAlphaNum(candidate.registrationNumber);
  const cleanCandPassport = cleanAlphaNum(candidate.passportNumber);
  const cleanCandContact = cleanDigits(candidate.contact);
  const candBirth = normalizeBirthDate(candidate.birthDate);
  const candNameNorm = normalizeName(candidate.name || '');
  const candNameCompact = compactName(candidate.name);
  const candNameKorNorm = normalizeName(candidate.nameKor || '');
  const candNameKorCompact = compactName(candidate.nameKor);

  // 2. Foreigner / Resident Registration Number (Highest confidence, unique in Korea)
  if (cleanCandRegNo && cleanCandRegNo.length >= 7) {
    const match = customerList.find(c => {
      const cReg = cleanAlphaNum(c.registrationNumber);
      return cReg && cReg.length >= 7 && cReg === cleanCandRegNo;
    });
    if (match) return match;
  }

  // 3. Passport Number Match (Very high confidence)
  if (cleanCandPassport && cleanCandPassport.length >= 6) {
    const match = customerList.find(c => {
      const cPass = cleanAlphaNum(c.passportNumber);
      return cPass && cPass.length >= 6 && cPass === cleanCandPassport;
    });
    if (match) return match;
  }

  // 4. Name + BirthDate Match (High confidence)
  if (candNameCompact && candBirth) {
    const match = customerList.find(c => {
      const cBirth = normalizeBirthDate(c.birthDate);
      if (!cBirth || cBirth !== candBirth) return false;

      const cNameNorm = normalizeName(c.name || '');
      const cNameCompact = compactName(c.name);
      const cNameKorCompact = compactName(c.nameKor);
      const cNormCompact = compactName(c.normalizedName);

      // Compare exact normalized name or compact name
      if (
        candNameNorm === cNameNorm ||
        candNameCompact === cNameCompact ||
        candNameCompact === cNormCompact ||
        (candNameKorCompact && candNameKorCompact === cNameKorCompact)
      ) {
        return true;
      }

      // Handle cases where English surname and given name order are swapped
      const candParts = candNameNorm.split(' ').filter(Boolean);
      const cParts = cNameNorm.split(' ').filter(Boolean);
      if (candParts.length > 1 && candParts.length === cParts.length) {
        const sortedCand = [...candParts].sort().join(' ');
        const sortedC = [...cParts].sort().join(' ');
        if (sortedCand === sortedC) return true;
      }

      return false;
    });
    if (match) return match;
  }

  // 5. Name + Contact Match (High confidence)
  if (candNameCompact && cleanCandContact && cleanCandContact.length >= 9) {
    const match = customerList.find(c => {
      const cContact = cleanDigits(c.contact);
      if (!cContact || cContact !== cleanCandContact) return false;

      const cNameNorm = normalizeName(c.name || '');
      const cNameCompact = compactName(c.name);
      const cNameKorCompact = compactName(c.nameKor);

      if (
        candNameNorm === cNameNorm ||
        candNameCompact === cNameCompact ||
        (candNameKorCompact && candNameKorCompact === cNameKorCompact)
      ) {
        return true;
      }

      const candParts = candNameNorm.split(' ').filter(Boolean);
      const cParts = cNameNorm.split(' ').filter(Boolean);
      if (candParts.length > 1 && candParts.length === cParts.length) {
        const sortedCand = [...candParts].sort().join(' ');
        const sortedC = [...cParts].sort().join(' ');
        if (sortedCand === sortedC) return true;
      }

      return false;
    });
    if (match) return match;
  }

  // 6. Korean Name (nameKor) + BirthDate or Contact
  if (candNameKorCompact) {
    const match = customerList.find(c => {
      const cNameKorCompact = compactName(c.nameKor) || compactName(c.name);
      if (!cNameKorCompact || cNameKorCompact !== candNameKorCompact) return false;

      const cBirth = normalizeBirthDate(c.birthDate);
      if (candBirth && cBirth && candBirth === cBirth) return true;

      const cContact = cleanDigits(c.contact);
      if (cleanCandContact && cContact && cleanCandContact.length >= 9 && cleanCandContact === cContact) return true;

      return false;
    });
    if (match) return match;
  }

  // 7. Exact Mobile Number (10~11 digits) Match when names are identical or one is unassigned
  if (cleanCandContact && cleanCandContact.length >= 10) {
    const match = customerList.find(c => {
      const cContact = cleanDigits(c.contact);
      if (!cContact || cContact !== cleanCandContact) return false;

      const cNameCompact = compactName(c.name);
      if (!cNameCompact || !candNameCompact) return true;
      return cNameCompact === candNameCompact;
    });
    if (match) return match;
  }

  return null;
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
