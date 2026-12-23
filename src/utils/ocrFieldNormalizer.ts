import { normalizeBirthDate } from "../lib/utils";

export interface OcrFieldReview {
  key: string;
  label: string;
  currentValue: string;
  ocrValue: string;
  confidence: "high" | "medium" | "low";
  shouldApply: boolean;
  isUncertain?: boolean;
  needsStaffCheck?: boolean;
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
  const uncertainSet = new Set<string>(
    Array.isArray(ocrData?.uncertainFields) ? ocrData.uncertainFields : []
  );

  if (isPassport) {
    // 1. Name (not check-digit verified -> staff confirmation required)
    const curName = customer.customerName || "";
    const ocrName = ocrData.fullName || "";
    const nameUncertain = uncertainSet.has("customerName") || uncertainSet.has("fullName") || !ocrName;
    reviews.push({
      key: "customerName",
      label: "영문성명/이름",
      currentValue: curName,
      ocrValue: ocrName,
      confidence: nameUncertain
        ? "low"
        : ocrData.fieldConfidence?.name || (validations.composite !== false ? "medium" : "low"),
      shouldApply: !!ocrName && curName !== ocrName && !nameUncertain,
      isUncertain: nameUncertain,
      needsStaffCheck: true,
    });

    // 2. Birthdate (check-digit verified)
    const curBirth = normalizeBirthDate(customer.customerBirthDate) || "";
    const ocrBirth = normalizeBirthDate(ocrData.birthDate) || "";
    const birthInvalid =
      validations.birthDate === false ||
      uncertainSet.has("birthDate") ||
      uncertainSet.has("customerBirthDate") ||
      !ocrBirth;
    reviews.push({
      key: "customerBirthDate",
      label: "생년월일",
      currentValue: curBirth,
      ocrValue: ocrBirth,
      confidence: !birthInvalid ? "high" : "low",
      shouldApply: !!ocrBirth && curBirth !== ocrBirth && !birthInvalid,
      isUncertain: birthInvalid,
    });

    // 3. Nationality (not check-digit verified -> staff confirmation required)
    const curNat = customer.nationality || "";
    const ocrNat = ocrData.nationality || "";
    const natUncertain = uncertainSet.has("nationality") || !ocrNat;
    reviews.push({
      key: "nationality",
      label: "국적",
      currentValue: curNat,
      ocrValue: ocrNat,
      confidence: natUncertain
        ? "low"
        : ocrData.fieldConfidence?.nationality || (validations.composite !== false ? "medium" : "low"),
      shouldApply: !!ocrNat && curNat !== ocrNat && !natUncertain,
      isUncertain: natUncertain,
      needsStaffCheck: true,
    });

    // 4. Passport Number (check-digit verified)
    const curPassport = customer.passportNumber || "";
    const ocrPassport = ocrData.passportNumber || "";
    const passportInvalid =
      validations.passportNumber === false ||
      uncertainSet.has("passportNumber") ||
      !ocrPassport;
    reviews.push({
      key: "passportNumber",
      label: "여권번호",
      currentValue: curPassport,
      ocrValue: ocrPassport,
      confidence: !passportInvalid ? "high" : "low",
      shouldApply: !!ocrPassport && curPassport !== ocrPassport && !passportInvalid,
      isUncertain: passportInvalid,
    });

    // 5. Passport Expiry Date (check-digit verified)
    const curExpiry = customer.passportExpiryDate || "";
    const ocrExpiry = ocrData.passportExpiryDate || "";
    const expiryInvalid =
      validations.passportExpiryDate === false ||
      uncertainSet.has("passportExpiryDate") ||
      !ocrExpiry;
    reviews.push({
      key: "passportExpiryDate",
      label: "여권만료일",
      currentValue: curExpiry,
      ocrValue: ocrExpiry,
      confidence: !expiryInvalid ? "high" : "low",
      shouldApply: !!ocrExpiry && curExpiry !== ocrExpiry && !expiryInvalid,
      isUncertain: expiryInvalid,
    });

    // 5.5 Passport Issue Date (not check-digit verified; unreadable -> leave empty & highlight yellow)
    const curIssue = customer.passportIssueDate || "";
    const ocrIssue = ocrData.passportIssueDate || "";
    const hasIssueWarnings =
      Array.isArray(ocrData.passportIssueDateWarnings) &&
      ocrData.passportIssueDateWarnings.length > 0;
    const issueUncertain =
      !ocrIssue ||
      uncertainSet.has("passportIssueDate") ||
      ocrData.passportIssueDateConfidence === "low";
    reviews.push({
      key: "passportIssueDate",
      label: "여권발급일",
      currentValue: curIssue,
      ocrValue: ocrIssue,
      confidence: !ocrIssue ? "low" : ocrData.passportIssueDateConfidence || "medium",
      shouldApply: !!ocrIssue && curIssue !== ocrIssue && !hasIssueWarnings,
      isUncertain: issueUncertain,
      needsStaffCheck: true,
    });

    // 6. Sex / Gender (not check-digit verified -> staff confirmation required)
    const curGender = customer.customerGender || "";
    const ocrGender = ocrData.sex || "";
    const genderUncertain = uncertainSet.has("sex") || uncertainSet.has("customerGender") || !ocrGender;
    reviews.push({
      key: "customerGender",
      label: "성별",
      currentValue: curGender,
      ocrValue: ocrGender,
      confidence: genderUncertain ? "low" : "medium",
      shouldApply: !!ocrGender && curGender !== ocrGender && !genderUncertain,
      isUncertain: genderUncertain,
      needsStaffCheck: true,
    });
  } else {
    // Alien Registration Card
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
