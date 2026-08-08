import { normalizeName, normalizeBirthDate } from "../lib/utils";

export interface OcrFieldReview {
  key: string;
  label: string;
  currentValue: string;
  ocrValue: string;
  confidence: "high" | "medium" | "low";
  shouldApply: boolean;
}

/**
 * Normalizes text fields by trimming and converting to uppercase
 */
export function normalizeText(val: string | null | undefined): string {
  if (!val) return "";
  return val.trim().toUpperCase();
}

/**
 * Returns a list of comparable fields between existing customer info and OCR results
 */
export function compareCustomerAndOcr(
  customer: any, // Customer type
  ocrData: any,  // OCR data object
  isPassport: boolean
): OcrFieldReview[] {
  const reviews: OcrFieldReview[] = [];
  const validations = ocrData?.fieldValidation || {};
  
  if (isPassport) {
    // 1. Name
    const curName = customer.customerName || "";
    const ocrName = ocrData.fullName || "";
    reviews.push({
      key: "customerName",
      label: "영문성명/이름",
      currentValue: curName,
      ocrValue: ocrName,
      confidence: ocrData.fieldConfidence?.name || ((ocrName && validations.composite !== false) ? "high" : "low"),
      shouldApply: !!ocrName && curName !== ocrName && (ocrData.fieldConfidence?.name === "high" || (!ocrData.fieldConfidence && validations.composite !== false)),
    });
    
    // 2. Birthdate
    const curBirth = normalizeBirthDate(customer.customerBirthDate) || "";
    const ocrBirth = normalizeBirthDate(ocrData.birthDate) || "";
    reviews.push({
      key: "customerBirthDate",
      label: "생년월일",
      currentValue: curBirth,
      ocrValue: ocrBirth,
      confidence: (ocrBirth && validations.birthDate !== false) ? "high" : "low",
      shouldApply: !!ocrBirth && curBirth !== ocrBirth && validations.birthDate !== false,
    });
    
    // 3. Nationality
    const curNat = customer.nationality || "";
    const ocrNat = ocrData.nationality || "";
    reviews.push({
      key: "nationality",
      label: "국적",
      currentValue: curNat,
      ocrValue: ocrNat,
      confidence: ocrData.fieldConfidence?.nationality || ((ocrNat && validations.composite !== false) ? "high" : "low"),
      shouldApply: !!ocrNat && curNat !== ocrNat && (ocrData.fieldConfidence?.nationality === "high" || (!ocrData.fieldConfidence && validations.composite !== false)),
    });
    
    // 4. Passport Number
    const curPassport = customer.passportNumber || "";
    const ocrPassport = ocrData.passportNumber || "";
    reviews.push({
      key: "passportNumber",
      label: "여권번호",
      currentValue: curPassport,
      ocrValue: ocrPassport,
      confidence: (ocrPassport && validations.passportNumber !== false) ? "high" : "low",
      shouldApply: !!ocrPassport && curPassport !== ocrPassport && validations.passportNumber !== false,
    });
    
    // 5. Passport Expiry Date
    const curExpiry = customer.passportExpiryDate || "";
    const ocrExpiry = ocrData.passportExpiryDate || "";
    reviews.push({
      key: "passportExpiryDate",
      label: "여권만료일",
      currentValue: curExpiry,
      ocrValue: ocrExpiry,
      confidence: (ocrExpiry && validations.passportExpiryDate !== false) ? "high" : "low",
      shouldApply: !!ocrExpiry && curExpiry !== ocrExpiry && validations.passportExpiryDate !== false,
    });
    
    // 5.5 Passport Issue Date (Stage 2 - Active Form Application)
    const curIssue = customer.passportIssueDate || "";
    const ocrIssue = ocrData.passportIssueDate || "";
    const hasIssueWarnings = ocrData.passportIssueDateWarnings && ocrData.passportIssueDateWarnings.length > 0;
    reviews.push({
      key: "passportIssueDate",
      label: "여권발급일",
      currentValue: curIssue,
      ocrValue: ocrIssue,
      confidence: ocrData.passportIssueDateConfidence || "low",
      shouldApply: !!ocrIssue && curIssue !== ocrIssue && !hasIssueWarnings,
    });
    
    // 6. Sex / Gender
    const curGender = customer.customerGender || "";
    const ocrGender = ocrData.sex || "";
    reviews.push({
      key: "customerGender",
      label: "성별",
      currentValue: curGender,
      ocrValue: ocrGender,
      confidence: ocrGender ? "high" : "low",
      shouldApply: !!ocrGender && curGender !== ocrGender,
    });
  } else {
    // Alien Registration Card
    // 1. Name
    const curName = customer.customerName || "";
    const ocrName = ocrData.fullName || "";
    reviews.push({
      key: "customerName",
      label: "성명/이름",
      currentValue: curName,
      ocrValue: ocrName,
      confidence: ocrName ? "medium" : "low",
      shouldApply: !!ocrName && curName !== ocrName,
    });
    
    // 2. Birthdate (from registration number)
    const curBirth = normalizeBirthDate(customer.customerBirthDate) || "";
    const ocrBirth = normalizeBirthDate(ocrData.birthDate) || "";
    reviews.push({
      key: "customerBirthDate",
      label: "생년월일",
      currentValue: curBirth,
      ocrValue: ocrBirth,
      confidence: ocrBirth ? "high" : "low",
      shouldApply: !!ocrBirth && curBirth !== ocrBirth,
    });
    
    // 3. Nationality
    const curNat = customer.nationality || "";
    const ocrNat = ocrData.nationality || "";
    reviews.push({
      key: "nationality",
      label: "국적",
      currentValue: curNat,
      ocrValue: ocrNat,
      confidence: ocrNat ? "medium" : "low",
      shouldApply: !!ocrNat && curNat !== ocrNat,
    });
    
    // 4. Registration Number (외국인등록번호)
    const curRegNum = customer.registrationNumber || "";
    const ocrRegNum = ocrData.alienRegistrationNumber || "";
    reviews.push({
      key: "registrationNumber",
      label: "외국인등록번호",
      currentValue: curRegNum,
      ocrValue: ocrRegNum,
      confidence: ocrRegNum ? "high" : "low",
      shouldApply: !!ocrRegNum && curRegNum !== ocrRegNum,
    });
    
    // 5. Visa Type (체류자격)
    const curVisa = customer.visaType || "";
    const ocrVisa = ocrData.visaType || "";
    reviews.push({
      key: "visaType",
      label: "체류자격",
      currentValue: curVisa,
      ocrValue: ocrVisa,
      confidence: ocrVisa ? "medium" : "low",
      shouldApply: !!ocrVisa && curVisa !== ocrVisa,
    });
    
    // 6. Stay Expiry Date (체류만료일)
    const curStayExpiry = customer.stayEndDate || ""; 
    const ocrStayExpiry = ocrData.stayExpiryDate || "";
    reviews.push({
      key: "stayEndDate",
      label: "체류만료일",
      currentValue: curStayExpiry,
      ocrValue: ocrStayExpiry,
      confidence: ocrStayExpiry ? "medium" : "low",
      shouldApply: !!ocrStayExpiry && curStayExpiry !== ocrStayExpiry,
    });
  }
  
  return reviews;
}
