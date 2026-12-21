import { PDFDocument } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { embedKoreanFont } from "../utils/pdfFontLoader";
import { doc, getDoc, updateDoc } from "firebase/firestore";
import { db, auth } from "../firebase";
import { resolveProductionPdfMapping, findTemplateDocument } from "./pdfTemplateMappingService";
import { resolveProductionPdfSource } from "./productionPdfTemplateService";
import { renderPdfMappings, RenderPdfStats } from "../utils/renderPdfMappings";
import { normalizeCanonicalNationality } from "../utils/pdfMappingValueResolver";
import { formatEducationLevel } from "../utils/checklistOcrMapper";
import { pdfTemplateRegistry, getPdfTemplateRegistryEntry } from "../config/pdfTemplateRegistry";
import { UserProfile, Customer } from "../types";
import { ensureJobSeekerFolder, uploadFileToDrive } from "./googleApiService";
import {
  addUnifiedFile,
  saveOrphanUploadToLocalStorage,
  UnifiedFilePayload,
  UnifiedFileRecord
} from "./unifiedFileService";
import {
  resolveCustomerActiveSignature,
  fetchSignaturePngBytes,
  templateHasSignatureMapping,
  createSignatureUsageMeta,
} from "./pdfSignatureService";
import { CustomerActiveSignature } from "../types";
import { PdfSignatureUsage } from "../types/pdfMapping";
import { isOtherTaskContent } from "../utils/taskContentUtils";

export interface JobSeekerPdfGenerationOptions {
  task?: any;
  customer?: Customer | null;
  profile?: UserProfile | null;
  customFieldValues?: Record<string, any>;
  applicationDate?: Date;
  useCustomerSignature?: boolean;
}

export interface GeneratedJobSeekerPdfResult {
  pdfBytes: Uint8Array;
  blob: Blob;
  objectUrl: string;
  pageCount: number;
  fileName: string;
  templateKey: string;
  templateTitle: string;
  activeVersionId?: string;
  activeVersionNumber?: number;
  sourceType: string;
  stats: RenderPdfStats;
  fieldValues: Record<string, any>;
  signatureUsage?: PdfSignatureUsage | null;
  hasSignatureField?: boolean;
  activeSignature?: CustomerActiveSignature | null;
}

/**
 * Fetches the full document for 1 specific Job Seeker without full-collection subscriptions.
 */
export async function fetchSingleJobSeekerFullData(seekerId: string): Promise<any | null> {
  if (!seekerId) return null;
  try {
    const seekerDocRef = doc(db, "foreign_job_seekers", seekerId);
    const seekerSnap = await getDoc(seekerDocRef);
    if (!seekerSnap.exists()) {
      return null;
    }
    const seekerData: any = { id: seekerSnap.id, ...seekerSnap.data() };
    
    // Optionally fetch linked customer if present to ensure no data is missed
    if (seekerData.customerId) {
      try {
        const custDocRef = doc(db, "customers", seekerData.customerId);
        const custSnap = await getDoc(custDocRef);
        if (custSnap.exists()) {
          const custData: any = { id: custSnap.id, ...custSnap.data() };
          seekerData._linkedCustomer = custData;
          if (!seekerData.nationality && custData.nationality) {
            seekerData.nationality = custData.nationality;
          }
          if (!seekerData.gender && custData.gender) {
            seekerData.gender = custData.gender;
          }
          if (!seekerData.contact && custData.contact) {
            seekerData.contact = custData.contact;
          }
        }
      } catch (custErr) {
        console.warn("[JobSeeker PDF] Single customer fetch warning:", custErr);
      }
    }

    return seekerData;
  } catch (err) {
    console.error(`[JobSeeker PDF] Error fetching single job seeker (${seekerId}):`, err);
    throw err;
  }
}

/**
 * Helper to format date parts (YYYY, MM, DD).
 */
function parseDateParts(dateVal: any): { year: string; month: string; day: string; formatted: string } {
  if (!dateVal) return { year: "", month: "", day: "", formatted: "" };

  let d: Date | null = null;
  if (dateVal instanceof Date) {
    d = dateVal;
  } else if (typeof dateVal === "string") {
    const cleaned = dateVal.trim().replace(/\./g, "-").replace(/\//g, "-");
    const parsed = new Date(cleaned);
    if (!isNaN(parsed.getTime())) {
      d = parsed;
    } else {
      // Manual regex match for YYYY-MM-DD or YYYYMMDD
      const m = cleaned.match(/^(\d{4})[-.]?(\d{1,2})[-.]?(\d{1,2})/);
      if (m) {
        return {
          year: m[1],
          month: m[2].padStart(2, "0"),
          day: m[3].padStart(2, "0"),
          formatted: `${m[1]}.${m[2].padStart(2, "0")}.${m[3].padStart(2, "0")}`
        };
      }
    }
  } else if (typeof dateVal === "object" && typeof dateVal.toDate === "function") {
    // Firestore Timestamp
    d = dateVal.toDate();
  }

  if (d && !isNaN(d.getTime())) {
    const year = d.getFullYear().toString();
    const month = (d.getMonth() + 1).toString().padStart(2, "0");
    const day = d.getDate().toString().padStart(2, "0");
    return { year, month, day, formatted: `${year}.${month}.${day}` };
  }

  return { year: "", month: "", day: "", formatted: String(dateVal || "") };
}

/**
 * Number to Korean monetary text (e.g. 1500000 -> "일백오십만")
 */
function numberToKoreanMonetary(num: number): string {
  if (!num || isNaN(num) || num <= 0) return "";
  const units = ["", "만", "억", "조"];
  const smallUnits = ["", "일", "이", "삼", "사", "오", "육", "칠", "팔", "구"];
  const posUnits = ["", "십", "백", "천"];

  let result = "";
  let unitIdx = 0;
  let temp = Math.floor(num);

  while (temp > 0) {
    const chunk = temp % 10000;
    if (chunk > 0) {
      let chunkStr = "";
      let cTemp = chunk;
      for (let i = 0; i < 4; i++) {
        const digit = cTemp % 10;
        if (digit > 0) {
          chunkStr = smallUnits[digit] + posUnits[i] + chunkStr;
        }
        cTemp = Math.floor(cTemp / 10);
      }
      result = chunkStr + units[unitIdx] + " " + result;
    }
    unitIdx++;
    temp = Math.floor(temp / 10000);
  }

  return result.trim() + "원정";
}

/**
 * Formats a person's display name according to foreigner vs domestic rules:
 * - Foreigner (외국인): "영문명 (한글명)", or "영문명" if no Korean name exists.
 * - Domestic (내국인): "한글명" only (fallback to English if no Korean).
 */
export function formatPersonDisplayName(
  jobSeeker: any,
  customer?: any,
  task?: any
): {
  formattedName: string;
  cleanEngName: string;
  cleanKorName: string;
  surname: string;
  givenNames: string;
  isDomestic: boolean;
} {
  const s: any = jobSeeker || {};
  const c: any = customer || s._linkedCustomer || {};
  const t: any = task || {};

  // 1. Determine Domestic (내국인) vs Foreigner (외국인)
  const nationality = normalizeCanonicalNationality(
    s.nationality ||
    s.nationalityName ||
    s.country ||
    c.nationality ||
    c.nationalityName ||
    c.country ||
    ""
  );
  const isDomestic =
    s.customerType === "domestic" ||
    s.type === "domestic" ||
    c.type === "domestic" ||
    t.customerType === "domestic" ||
    s.isDomestic === true ||
    c.isDomestic === true ||
    ["대한민국", "한국", "내국인", "KR", "KOREA", "South Korea", "Republic of Korea"].includes(nationality);

  // 2. Extract and sanitize English & Korean raw names
  let rawEngName = (s.englishName || s.fullName || s.name || c.englishName || c.name || "").trim();
  let rawKorName = (s.nameKor || s.koreanName || c.nameKor || c.koreanName || "").trim();

  // If rawEngName has embedded parenthesis e.g. "KHATRI PREM BAHADUR (프램)"
  if (rawEngName.includes("(") && rawEngName.includes(")")) {
    const match = rawEngName.match(/^(.*?)\s*\((.*?)\)$/);
    if (match) {
      const p1 = match[1].trim();
      const p2 = match[2].trim();
      if (/[가-힣]/.test(p2) && !rawKorName) {
        rawKorName = p2;
      }
      if (!/[가-힣]/.test(p1)) {
        rawEngName = p1;
      }
    }
  }

  // If rawEngName only consists of Korean characters and rawKorName is empty
  if (/^[가-힣\s]+$/.test(rawEngName) && !rawKorName) {
    rawKorName = rawEngName;
  }

  const cleanEngName = rawEngName.replace(/\(.*?\)/g, "").trim();
  const cleanKorName = rawKorName.replace(/[()]/g, "").trim();

  // Split English surname / givenNames
  let surname = "";
  let givenNames = "";
  if (cleanEngName) {
    const parts = cleanEngName.split(" ").filter(Boolean);
    if (parts.length > 1) {
      surname = parts[0];
      givenNames = parts.slice(1).join(" ");
    } else {
      surname = cleanEngName;
    }
  }

  // 3. Format name based on nationality/type
  let formattedName = "";
  if (isDomestic) {
    // 내국인: 한글명만 표기
    formattedName = cleanKorName || cleanEngName || "";
  } else {
    // 외국인: 영문명(한글명), 한글명 없으면 영문만 표기
    if (cleanEngName && cleanKorName) {
      formattedName = `${cleanEngName} (${cleanKorName})`;
    } else if (cleanEngName) {
      formattedName = cleanEngName;
    } else if (cleanKorName) {
      formattedName = cleanKorName;
    }
  }

  return {
    formattedName,
    cleanEngName,
    cleanKorName,
    surname,
    givenNames,
    isDomestic,
  };
}

/**
 * Extracts comprehensive fieldValues dictionary from Job Seeker data.
 */
export function buildJobSeekerPdfFieldValues(
  jobSeeker: any,
  options: JobSeekerPdfGenerationOptions = {}
): Record<string, any> {
  const s: any = jobSeeker || {};
  const c: any = options.customer || s._linkedCustomer || {};
  const t: any = options.task || {};
  const p: any = options.profile || {};
  const appDate = options.applicationDate || new Date();

  const values: Record<string, any> = {};

  // 1. Personal & Name (Foreigner vs Domestic formatting)
  const nameInfo = formatPersonDisplayName(s, c, t);
  const formattedName = nameInfo.formattedName;
  const surname = nameInfo.surname;
  const givenNames = nameInfo.givenNames;
  const cleanEngName = nameInfo.cleanEngName;
  const cleanKorName = nameInfo.cleanKorName;
  const primaryName = cleanEngName || cleanKorName || formattedName;

  values["name"] = primaryName;
  values["fullName"] = primaryName;
  values["customerName"] = primaryName;
  values["jobSeekerName"] = primaryName;
  values["applicantName"] = primaryName;
  values["foreignerName"] = primaryName;
  values["name_combined"] = formattedName;
  values["customerName_combined"] = formattedName;

  const rawDelegatorName = (
    t?.jobSearchInfo?.delegatorName ||
    s?.jobSearchInfo?.delegatorName ||
    s?.delegatorName ||
    ""
  ).trim();
  const resolvedDelegatorName = rawDelegatorName || formattedName;

  values["delegatorName"] = resolvedDelegatorName;
  values["std_delegatorName"] = resolvedDelegatorName;
  values["std_delegatorName_bottom"] = resolvedDelegatorName;
  values["imm_delegatorName1"] = resolvedDelegatorName;
  values["imm_delegatorName2"] = resolvedDelegatorName;
  values["imm_delegatorName_bottom"] = resolvedDelegatorName;
  values["gapName"] = formattedName;
  values["gapName_noRep"] = formattedName;
  values["gapName_withRep"] = formattedName;
  values["gapName_sign_noRep"] = formattedName;
  values["gapName_sign_withRep"] = formattedName;
  values["signature_name"] = formattedName;

  values["englishName"] = cleanEngName || cleanKorName;
  values["nameEng"] = cleanEngName || cleanKorName;
  values["nameKor"] = cleanKorName || cleanEngName;
  values["koreanName"] = cleanKorName || cleanEngName;
  values["surname"] = surname;
  values["givenNames"] = givenNames;
  values["adminSurname"] = surname;
  values["adminGivenNames"] = givenNames;
  values["adminFullName"] = primaryName;

  // 2. Registration Number / Alien Reg No
  const rawReg = (s.registrationNumber || s.alienRegistrationNumber || s.alienRegNo || c.registrationNumber || "").trim();
  const cleanReg = rawReg.replace(/[^0-9]/g, "");
  let regFront = "";
  let regBack = "";
  let regFormatted = rawReg;
  if (cleanReg.length >= 6) {
    regFront = cleanReg.substring(0, 6);
    regBack = cleanReg.substring(6, 13);
    regFormatted = regBack ? `${regFront}-${regBack}` : regFront;
  }

  values["registrationNumber"] = regFormatted;
  values["alienRegistrationNumber"] = regFormatted;
  values["foreignerRegistrationNumber"] = regFormatted;
  values["alienRegNo"] = regFormatted;
  values["foreignerAlienRegNo"] = regFormatted;
  values["imm_alienRegNumber"] = regFormatted;
  values["rrn"] = regFormatted;
  values["arcNumber"] = regFormatted;
  values["arc"] = regFormatted;
  values["alienRegNo_1"] = regFront;
  values["alienRegNo_2"] = regBack;
  values["rrn_1"] = regFront;
  values["rrn_2"] = regBack;

  // 3. Birth Date
  const rawBirth = s.birthDate || c.birthDate || (regFront ? `19${regFront.substring(0, 2)}-${regFront.substring(2, 4)}-${regFront.substring(4, 6)}` : "");
  const birthParsed = parseDateParts(rawBirth);
  values["birthDate"] = birthParsed.formatted;
  values["birthYear"] = birthParsed.year;
  values["birthMonth"] = birthParsed.month;
  values["birthDay"] = birthParsed.day;
  values["foreignerBirthDate"] = birthParsed.formatted;
  values["delegatorBirthDate"] = birthParsed.formatted;
  values["std_delegatorBirthDate"] = birthParsed.year
    ? `${birthParsed.year}. ${birthParsed.month || "  "}. ${birthParsed.day || "  "}.`
    : "";

  // 4. Passport Info
  const passportNo = (s.passportNumber || s.passportNo || c.passportNumber || "").trim();
  values["passportNumber"] = passportNo;
  values["passportNo"] = passportNo;
  values["foreignerPassportNo"] = passportNo;

  const passIssue = parseDateParts(s.passportIssueDate || c.passportIssueDate);
  values["passportIssueDate"] = passIssue.formatted;
  values["passportIssueYear"] = passIssue.year;
  values["passportIssueMonth"] = passIssue.month;
  values["passportIssueDay"] = passIssue.day;

  const passExpiry = parseDateParts(s.passportExpiryDate || c.passportExpiryDate);
  values["passportExpiryDate"] = passExpiry.formatted;
  values["passportExpiryYear"] = passExpiry.year;
  values["passportExpiryMonth"] = passExpiry.month;
  values["passportExpiryDay"] = passExpiry.day;

  // 5. Nationality & Gender
  const rawNation =
    s.nationality ||
    s.nationalityName ||
    s.country ||
    s.countryName ||
    s.nation ||
    s.nationName ||
    s.foreignNationality ||
    s.nationalityKo ||
    s.countryKo ||
    c.nationality ||
    c.nationalityName ||
    c.country ||
    c.countryName ||
    c.nation ||
    c.nationName ||
    t.nationality ||
    t.country ||
    (s.jobSearchInfo && (s.jobSearchInfo.nationality || s.jobSearchInfo.nationalityName || s.jobSearchInfo.country || s.jobSearchInfo.countryName || s.jobSearchInfo.nation)) ||
    (c.jobSearchInfo && (c.jobSearchInfo.nationality || c.jobSearchInfo.nationalityName || c.jobSearchInfo.country || c.jobSearchInfo.countryName || c.jobSearchInfo.nation)) ||
    (s._linkedCustomer && (s._linkedCustomer.nationality || s._linkedCustomer.nationalityName || s._linkedCustomer.country || s._linkedCustomer.countryName || s._linkedCustomer.nation)) ||
    "";
  const nationality = normalizeCanonicalNationality(rawNation);

  values["nationality"] = nationality;
  values["nationalityName"] = nationality;
  values["country"] = nationality;
  values["countryName"] = nationality;
  values["nation"] = nationality;
  values["nationName"] = nationality;
  values["nationality_multiline"] = nationality;
  values["foreignerNationality"] = nationality;
  values["applicantNationality"] = nationality;
  values["jobSeekerNationality"] = nationality;
  values["customerNationality"] = nationality;
  values["imm_nationality"] = nationality;
  values["std_nationality"] = nationality;
  values["providerNationality"] = nationality;

  const rawGender = (s.gender || c.gender || "").toLowerCase();
  const isMale = rawGender === "male" || rawGender === "남" || rawGender === "남성" || rawGender === "m";
  const isFemale = rawGender === "female" || rawGender === "여" || rawGender === "여성" || rawGender === "f";
  values["gender"] = isMale ? "남" : (isFemale ? "여" : "");
  values["gender_male"] = isMale;
  values["gender_female"] = isFemale;

  // 6. Contact & Email
  const contact = (s.contact || s.phone || s.cellPhone || s.mobile || s.phoneNumber || c.contact || "").trim();
  values["contact"] = contact;
  values["phone"] = contact;
  values["mobile"] = contact;
  values["phoneNumber"] = contact;
  values["cellPhone"] = contact;
  values["foreignerPhone"] = contact;
  values["delegatorPhone"] = contact;
  values["std_delegatorPhone"] = contact;
  values["imm_delegatorPhone"] = contact;
  values["emergencyContact"] = s.emergencyContact || s.emergencyPhone || "";
  values["email"] = (s.email || c.email || "").trim();

  // 7. Address
  const rawAddr = (s.residence || s.address || c.address || "").trim();
  const rawDetailAddr = (s.detailedResidence || s.detailAddress || c.detailedAddress || "").trim();
  const fullAddress = [rawAddr, rawDetailAddr].filter(Boolean).join(" ");
  values["address"] = fullAddress;
  values["residence"] = fullAddress;
  values["detailedResidence"] = rawDetailAddr;
  values["detailAddress"] = rawDetailAddr;
  values["postalCode"] = (s.postalCode || s.zipCode || c.zipCode || "").trim();
  values["delegatorAddress"] = fullAddress;
  values["imm_delegatorAddress"] = fullAddress;
  values["gapAddress"] = fullAddress;

  // Split address into multi lines if needed
  if (fullAddress) {
    const words = fullAddress.split(" ");
    let firstLine = "";
    let secondLine = "";
    for (const word of words) {
      if (!secondLine && (firstLine === "" || firstLine.length + 1 + word.length <= 22)) {
        firstLine += (firstLine ? " " : "") + word;
      } else {
        secondLine += (secondLine ? " " : "") + word;
      }
    }
    if (secondLine) {
      values["std_delegatorAddress_multi"] = [firstLine, secondLine];
    } else {
      values["std_delegatorAddress_single"] = firstLine;
    }
  }

  // 8. Visa & Stay Status
  const visaType = (s.visaType || c.visaType || "").trim();
  values["visaType"] = visaType;
  values["visaStatus"] = visaType;
  values["foreignerVisaStatus"] = visaType;

  const stayStart = parseDateParts(s.stayStartDate || c.stayStartDate);
  values["stayStartDate"] = stayStart.formatted;
  const stayExpiry = parseDateParts(s.visaExpiryDate || s.stayExpiryDate || c.visaExpiryDate);
  values["visaExpiryDate"] = stayExpiry.formatted;
  values["stayExpiryDate"] = stayExpiry.formatted;
  values["periodOfStay"] = s.periodOfStay || c.periodOfStay || "";

  // 9. Workplace / Employer
  const workplace = (s.currentWorkplace || s.workplace || c.workplace || "").trim();
  values["workplace"] = workplace;
  values["currentWorkplace"] = workplace;
  values["companyName"] = workplace;
  values["businessNumber"] = s.businessNumber || c.businessNumber || "";
  values["workplaceAddress"] = s.workplaceAddress || "";
  values["workplaceContact"] = s.workplaceContact || "";
  values["salary"] = s.salary || "";

  // 10. Administrative Agent / Office (수임인/대리인)
  const agentName = (p.agentName || p.representativeName || p.name || "행정사").trim();
  const officeName = (p.officeName || p.companyName || "").trim();
  const agentPhone = (p.officePhone || p.phone || p.contact || "").trim();
  const agentAddress = (p.officeAddress || p.address || "").trim();
  const agentLicenseNo = (p.licenseNumber || p.agentRegistrationNumber || "").trim();

  values["delegateeName"] = agentName;
  values["agentName"] = agentName;
  values["std_delegateeName"] = agentName;
  values["imm_delegateeName1"] = agentName;
  values["imm_delegateeName2"] = agentName;
  values["eulName"] = agentName;
  values["eulRepresentative"] = agentName;
  values["eulName_withRep"] = agentName;
  values["eulName_sign_withRep"] = agentName;
  values["eulRepresentative_sign"] = agentName;
  values["eulAddress"] = agentAddress;
  values["delegateePhone"] = agentPhone;
  values["agentPhone"] = agentPhone;
  values["std_delegateePhone"] = agentPhone;
  values["imm_delegateePhone"] = agentPhone;
  values["delegateeAddress"] = agentAddress;
  values["agentAddress"] = agentAddress;
  values["std_delegateeAddress_single"] = agentAddress;
  values["imm_delegateeAddress"] = agentAddress;
  values["officeName"] = officeName;
  values["licenseNumber"] = agentLicenseNo;
  values["relationToDelegator"] = "행정사(대행자)";
  values["std_relationToDelegator"] = "행정사(대행자)";
  values["imm_relationToDelegator"] = "행정사(대행자)";

  const agentBirth = parseDateParts(p.birthDate);
  values["delegateeBirthDate"] = agentBirth.formatted;
  values["delegateeBirthYear"] = agentBirth.year;
  values["delegateeBirthMonth"] = agentBirth.month;
  values["delegateeBirthDay"] = agentBirth.day;
  values["std_delegateeBirthDate"] = agentBirth.year
    ? `${agentBirth.year}. ${agentBirth.month || "  "}. ${agentBirth.day || "  "}.`
    : "";

  // 11. Application / Contract Date
  const dateParts = parseDateParts(appDate);
  const rawDelegationDate = (
    t?.jobSearchInfo?.delegationDate ||
    s?.jobSearchInfo?.delegationDate ||
    s?.delegationDate ||
    ""
  ).trim();
  const parsedDelegationParts = rawDelegationDate ? parseDateParts(rawDelegationDate) : dateParts;
  const warrantDateParts = parsedDelegationParts.year ? parsedDelegationParts : dateParts;

  values["appDate"] = dateParts.formatted;
  values["applicationDate"] = dateParts.formatted;
  values["warrantDate"] = warrantDateParts.formatted;
  values["delegationDate"] = rawDelegationDate || warrantDateParts.formatted;
  values["contractDate"] = dateParts.formatted;
  values["fillDate"] = dateParts.formatted;
  values["warrantYear"] = warrantDateParts.year;
  values["std_warrantYear"] = warrantDateParts.year;
  values["imm_warrantYear"] = warrantDateParts.year;
  values["contractYear"] = dateParts.year;
  values["applicationYear"] = dateParts.year;
  values["pDate_year"] = dateParts.year;
  values["bDate_year"] = dateParts.year;

  values["warrantMonth"] = warrantDateParts.month;
  values["std_warrantMonth"] = warrantDateParts.month;
  values["imm_warrantMonth"] = warrantDateParts.month;
  values["contractMonth"] = dateParts.month;
  values["applicationMonth"] = dateParts.month;
  values["pDate_month"] = dateParts.month;
  values["bDate_month"] = dateParts.month;

  values["warrantDay"] = warrantDateParts.day;
  values["std_warrantDay"] = warrantDateParts.day;
  values["imm_warrantDay"] = warrantDateParts.day;
  values["contractDay"] = dateParts.day;
  values["applicationDay"] = dateParts.day;
  values["pDate_day"] = dateParts.day;
  values["bDate_day"] = dateParts.day;

  // 12. Tasks / Application Matters
  const isOtherTask = isOtherTaskContent(t.taskContent);
  const customOtherTitle = isOtherTask ? String(t.customTaskContent || "").trim() : "";
  const taskTitle = isOtherTask
    ? customOtherTitle
    : (t.taskContent || t.title || s.desiredVisaType || visaType || "출입국 민원 대행").trim();
  values["tasksStr"] = taskTitle;
  values["std_delegatedMatters"] = taskTitle
    ? [
        { index: "1.", title: `${taskTitle} 및 관련 서류 작성·제출`, note: "" },
        { index: "2.", title: "출입국·외국인청 접수 및 결과 수령", note: "" }
      ]
    : [];
  values["imm_immigrationMatters"] = isOtherTask
    ? []
    : [
        `[ V ] ${taskTitle}`,
        `[ V ] 외국인등록 및 체류관리 제반 업무`
      ];

  // 13. Fees & Contracts
  const totalFeeNum = Number(t.totalFee || s.totalFee || t.fee || 0);
  if (totalFeeNum > 0) {
    const formattedFee = totalFeeNum.toLocaleString();
    const korFee = numberToKoreanMonetary(totalFeeNum);
    values["amountStr"] = `일금 ${korFee} (₩${formattedFee})`;
    values["totalFee"] = `₩${formattedFee}`;
  } else {
    values["amountStr"] = "";
    values["totalFee"] = "";
  }
  values["article1"] = isOtherTask
    ? customOtherTitle
    : `${taskTitle} 업무 대행`;
  values["article14"] = "특약사항: 상호 협의에 따라 업무를 성실히 수행함.";
  values["payDateStr"] = dateParts.formatted;

  // 14. Residence Provider defaults
  values["relationshipText"] = "고용주 및 숙소제공자";
  values["ownershipType_self"] = true;
  values["housingType_house"] = true;

  // 15. Job Seeker Checklist & Registration specific computed values
  values["fillDate"] = s.fillDate || values["appDate"] || "";
  values["managementNo"] = s.managementNo || s.taskNumber || t.taskNumber || "";
  const bodyH = s.bodyHeight || s.height || "";
  const bodyW = s.bodyWeight || s.weight || "";
  values["height"] = bodyH ? `${bodyH}` : "";
  values["bodyHeight"] = bodyH ? `${bodyH}` : "";
  values["weight"] = bodyW ? `${bodyW}` : "";
  values["bodyWeight"] = bodyW ? `${bodyW}` : "";
  values["desiredVisaType"] = s.desiredVisaType || "";

  // Marital Status
  const marital = (s.maritalStatus || "").trim();
  values["maritalStatus"] = marital;
  values["maritalStatus_single"] = marital === "single" || marital === "미혼";
  values["maritalStatus_married"] = marital === "married" || marital === "기혼" || marital === "결혼";

  // Education
  const edu = (s.educationLevel || "").trim();
  const eduKorean = formatEducationLevel(edu);
  values["educationLevel"] = eduKorean;
  values["educationLevel_high"] = edu === "high" || edu === "고졸" || edu === "고등학교 졸업" || eduKorean === "고졸";
  values["educationLevel_associate"] = edu === "associate" || edu === "전문학사" || edu === "전문대" || eduKorean === "전문학사";
  values["educationLevel_bachelor"] = edu === "bachelor" || edu === "학사" || edu === "대학교 졸업" || eduKorean === "학사";
  values["educationLevel_master"] = edu === "master" || edu === "석사" || edu === "대학원 석사" || eduKorean === "석사";
  values["educationLevel_doctor"] = edu === "doctor" || edu === "박사" || edu === "대학원 박사" || eduKorean === "박사";
  values["schoolName"] = s.schoolName || "";
  values["residencePeriod"] = s.residencePeriod || "";
  values["jobSeekExpiryDate"] = s.jobSeekExpiryDate || s.jobSeekingExpiryDate || "";

  // Driver License
  const rawLicense = s.hasDriverLicense;
  const hasLic = rawLicense === "yes" || rawLicense === "유" || rawLicense === true;
  const noLic = rawLicense === "no" || rawLicense === "무" || rawLicense === false;
  values["hasDriverLicense"] = hasLic ? "유" : (noLic ? "무" : (typeof rawLicense === "string" ? rawLicense : ""));
  values["hasDriverLicense_yes"] = hasLic;
  values["hasDriverLicense_no"] = noLic;
  values["certifications"] = s.certifications || "";

  // Language Levels
  values["topikLevel"] = s.topikLevel || "";
  values["kiipLevel"] = s.kiipLevel || "";
  const korEval = (s.koreanEvaluation || "").trim();
  values["koreanEvaluation"] = korEval;
  values["koreanEvaluation_high"] = korEval === "high" || korEval === "상" || korEval === "상 (능숙)";
  values["koreanEvaluation_mid"] = korEval === "mid" || korEval === "중" || korEval === "중 (보통)";
  values["koreanEvaluation_low"] = korEval === "low" || korEval === "하" || korEval === "하 (기초)";

  // Current Workplace Details
  values["currentManager"] = s.currentManager || "";
  values["currentJobDescription"] = s.currentJobDescription || "";
  values["currentWorkplaceContact"] = s.currentWorkplaceContact || "";
  values["workPeriod"] = s.workPeriod || "";
  values["currentSalary"] = s.currentSalary || "";
  values["currentWorkplaceAddress"] = s.currentWorkplaceAddress || "";
  values["currentWorkplaceDetailAddress"] = s.currentWorkplaceDetailAddress || "";
  values["reasonForLeaving"] = s.reasonForLeaving || "";

  // Previous Workplace 2 Details
  const pw2 = Array.isArray(s.prevWorkplaces) && s.prevWorkplaces.length > 0 ? s.prevWorkplaces[0] : null;
  values["prevCompany2_name"] = pw2?.companyName || s.prevWorkplace2Company || "";
  values["prevCompany2_ceo"] = pw2?.ceo || pw2?.representative || s.prevWorkplace2Ceo || "";
  values["prevCompany2_job"] = pw2?.job || pw2?.jobRole || s.prevWorkplace2Job || "";
  values["prevCompany2_phone"] = pw2?.contact || pw2?.phone || s.prevWorkplace2Contact || "";
  values["prevCompany2_period"] = pw2?.period || (pw2?.startDate && pw2?.endDate ? `${pw2.startDate} ~ ${pw2.endDate}` : '') || s.prevWorkplace2Period || "";
  values["prevCompany2_wage"] = pw2?.salary || s.prevWorkplace2Salary || "";
  values["prevCompany2_location"] = pw2?.address || pw2?.location || s.prevWorkplace2Address || "";
  values["prevCompany2_detailAddress"] = pw2?.detailAddress || pw2?.detailedAddress || s.prevWorkplace2DetailAddress || "";
  values["prevCompany2_reason"] = pw2?.reasonForLeaving || s.prevWorkplace2ReasonForLeaving || "";

  // Desired Conditions
  const taskDesiredConds = t?.jobSearchInfo?.desiredJobConditions || s?.jobSearchInfo?.desiredJobConditions || {};
  values["desiredJobType"] = s.desiredJobType || taskDesiredConds.desiredJobType || s.desiredJob1 || "";
  values["workingHoursStart"] = s.workingHoursStart || taskDesiredConds.workingHoursStart || "";
  values["workingHoursEnd"] = s.workingHoursEnd || taskDesiredConds.workingHoursEnd || "";
  values["desiredJobNotes"] = s.desiredJobNotes || "";
  values["desiredLocation"] = s.desiredLocation || taskDesiredConds.desiredWorkArea || "";
  values["availableStartDate"] = s.availableStartDate || (taskDesiredConds as any).availableStartDate || "";
  values["desiredSalary"] = s.desiredSalary || taskDesiredConds.desiredSalary || "";
  values["desiredBonus"] = s.desiredBonus || taskDesiredConds.desiredBonus || "";
  values["desiredWorkDaysPerWeek"] = s.desiredWorkDaysPerWeek || taskDesiredConds.workDaysPerWeek || "";

  const dnShift = (s.dayNightShift || "").trim();
  values["dayNightShift"] = dnShift;
  values["dayNightShift_day"] = dnShift === "day" || dnShift === "주간";
  values["dayNightShift_night"] = dnShift === "night" || dnShift === "야간";
  values["dayNightShift_none"] = dnShift === "none" || dnShift === "무관" || dnShift === "관계없음";

  const shiftPoss = s.shiftWorkPossible;
  const isShiftY = shiftPoss === "possible" || shiftPoss === "Y" || shiftPoss === "가능" || shiftPoss === true;
  const isShiftN = shiftPoss === "impossible" || shiftPoss === "N" || shiftPoss === "불가" || shiftPoss === false;
  values["shiftWorkPossible"] = isShiftY ? "가능" : (isShiftN ? "불가" : (typeof shiftPoss === "string" ? shiftPoss : ""));
  values["shiftWorkPossible_y"] = isShiftY;
  values["shiftWorkPossible_n"] = isShiftN;

  const meals = Array.isArray(s.mealsProvided) ? s.mealsProvided.join(", ") : (s.mealsProvided || "");
  values["mealsProvided"] = meals;
  values["mealsProvided_breakfast"] = meals.includes("조식");
  values["mealsProvided_lunch"] = meals.includes("중식");
  values["mealsProvided_dinner"] = meals.includes("석식");

  const dorm = s.dormitoryProvided;
  const isDormY = dorm === "yes" || dorm === "유" || dorm === "희망" || dorm === true || dorm === "O" || (typeof dorm === "string" && (dorm.startsWith("O") || dorm === "Y"));
  const isDormN = dorm === "no" || dorm === "무" || dorm === "불필요" || dorm === false || dorm === "X" || (typeof dorm === "string" && (dorm.startsWith("X") || dorm === "N"));
  const isDormNone = dorm === "관계없음" || dorm === "무관" || dorm === "none" || dorm === "상관없음";
  values["dormitoryProvided"] = isDormY ? "유" : (isDormN ? "무" : (isDormNone ? "무관" : (typeof dorm === "string" ? dorm : "")));
  values["dormitoryProvided_yes"] = isDormY;
  values["dormitoryProvided_no"] = isDormN;
  values["dormitoryProvided_none"] = isDormNone;

  const holidaysStr = (() => {
    if (typeof s.holidays === "string" && s.holidays.trim()) return s.holidays;
    const hObj = taskDesiredConds.holidays;
    if (hObj && typeof hObj === "object") {
      const hParts: string[] = [];
      if (hObj.sunday) hParts.push("일요일");
      if (hObj.weeklySaturday) hParts.push("매주 토요일");
      if (hObj.biweeklySaturday) hParts.push("격주 토요일");
      if (hObj.holiday) hParts.push(hObj.holidayType === "unpaid" ? "공휴일(무급)" : "공휴일(유급)");
      if (typeof hObj.other === "string" && hObj.other.trim()) hParts.push(hObj.other.trim());
      return hParts.join(", ");
    }
    return "";
  })();
  const isSun = holidaysStr.includes("일요일");
  const isWeeklySat = holidaysStr.includes("매주 토요일") || holidaysStr.includes("매주토요일");
  const isBiweeklySat = holidaysStr.includes("격주 토요일") || holidaysStr.includes("격주토요일");
  const isHoliday = holidaysStr.includes("공휴일");
  const isPaid = holidaysStr.includes("공휴일(유급)") || holidaysStr.includes("유급") || (isHoliday && !holidaysStr.includes("무급"));
  const isUnpaid = holidaysStr.includes("공휴일(무급)") || holidaysStr.includes("무급");

  const parts = holidaysStr.split(/[,/·\n]+/).map((p) => p.trim()).filter(Boolean);
  const customParts = parts.filter((p) => !p.includes("일요일") && !p.includes("토요일") && !p.includes("공휴일"));
  const otherText = customParts.join(", ");
  const isOther = otherText.length > 0 || holidaysStr.includes("기타");

  values["holidays"] = holidaysStr;
  values["holidays_sunday"] = isSun;
  values["holidays_weeklySaturday"] = isWeeklySat;
  values["holidays_biweeklySaturday"] = isBiweeklySat;
  values["holidays_holiday"] = isHoliday;
  values["holidays_paid"] = isPaid;
  values["holidays_unpaid"] = isUnpaid;
  values["holidays_otherCheck"] = isOther;
  values["holidays_other"] = otherText;

  // Consultation
  values["consultationDate"] = s.consultationDate || "";
  values["consultant"] = s.consultant || "";
  values["notes"] = s.notes || "";

  // 16. Merge all raw seeker properties so custom fields match
  Object.keys(s).forEach((key) => {
    if (values[key] === undefined && s[key] !== undefined && s[key] !== null) {
      values[key] = s[key];
    }
  });

  // 17. Merge custom field overrides if provided
  if (options.customFieldValues) {
    Object.keys(options.customFieldValues).forEach((key) => {
      values[key] = options.customFieldValues![key];
    });
  }

  return values;
}

/**
 * Generates filled PDF in-browser using active version of mapping & source.
 * Strictly avoids falling back to unrelated templates if source loading fails.
 */
export async function generateJobSeekerFilledPdf(
  templateKey: string,
  jobSeeker: any,
  options: JobSeekerPdfGenerationOptions = {}
): Promise<GeneratedJobSeekerPdfResult> {
  if (!templateKey) {
    throw new Error("서식 키(templateKey)가 지정되지 않았습니다.");
  }

  const registryEntry = getPdfTemplateRegistryEntry(templateKey);
  let templateTitle = registryEntry?.titleKo || "";
  if (!templateTitle) {
    try {
      const docInfo = await findTemplateDocument(templateKey);
      templateTitle = docInfo?.data?.name || templateKey;
    } catch {
      templateTitle = templateKey;
    }
  }

  // 1. Resolve Active Production PDF Mapping
  const resolvedMapping = await resolveProductionPdfMapping(templateKey);
  const mappingFields = resolvedMapping?.mapping?.fields || [];
  if (!resolvedMapping || !resolvedMapping.mapping || mappingFields.length === 0) {
    throw new Error(`서식 '${templateTitle}'에 대한 좌표 매핑 데이터가 존재하지 않거나 유효하지 않습니다.`);
  }

  // 2. Resolve Active Production PDF Source (Byte buffer)
  const sourceResult = await resolveProductionPdfSource(templateKey);
  if (!sourceResult || !sourceResult.bytes || sourceResult.bytes.length === 0) {
    throw new Error(`서식 '${templateTitle}'의 PDF 원본 파일을 불러올 수 없습니다.`);
  }

  // 3. Load PDF in pdf-lib
  let pdfDoc: PDFDocument;
  try {
    pdfDoc = await PDFDocument.load(sourceResult.bytes);
  } catch (loadErr: any) {
    throw new Error(`PDF 원본 파일 형식이 올바르지 않습니다: ${loadErr?.message || loadErr}`);
  }

  // 4. Register fontkit & embed Korean font
  const customFont = await embedKoreanFont(pdfDoc);

  // 5. Build field values from Job Seeker
  const fieldValues = buildJobSeekerPdfFieldValues(jobSeeker, options);

  // 5.5. Electronic Signature Resolution & Embedding (IMAGE Mapping)
  const hasSignatureField = templateHasSignatureMapping(mappingFields);
  let activeSignature: CustomerActiveSignature | null = null;
  let signatureUsage: PdfSignatureUsage | null = null;

  if (hasSignatureField) {
    const targetCustomerId =
      jobSeeker.customerId ||
      jobSeeker._linkedCustomer?.id ||
      options.customer?.id ||
      options.task?.customerId;

    if (targetCustomerId) {
      activeSignature = await resolveCustomerActiveSignature(
        targetCustomerId,
        options.customer ? [options.customer] : (jobSeeker._linkedCustomer ? [jobSeeker._linkedCustomer] : undefined)
      );

      // Only embed if customer has an active signature AND useCustomerSignature is not explicitly false
      if (activeSignature && activeSignature.fileId && options.useCustomerSignature !== false) {
        try {
          const pngBytes = await fetchSignaturePngBytes(activeSignature.fileId);
          const pdfImage = await pdfDoc.embedPng(pngBytes);
          fieldValues["customerSignature"] = pdfImage;
          signatureUsage = createSignatureUsageMeta({
            customerId: targetCustomerId,
            activeSignature,
            templateId: templateKey,
            templateVersionId: resolvedMapping.activeVersionId,
          });
        } catch (sigErr) {
          console.warn("[jobSeekerPdfFillService] Failed to load/embed customer signature PNG:", sigErr);
          fieldValues["customerSignature"] = null;
        }
      } else {
        fieldValues["customerSignature"] = null;
      }
    } else {
      fieldValues["customerSignature"] = null;
    }
  }

  // 6. Draw mappings onto PDF pages
  const pages = pdfDoc.getPages();
  const stats = renderPdfMappings(pages, mappingFields, fieldValues, customFont);

  // 7. Save PDF and generate Blob
  const savedBytes = await pdfDoc.save();
  const blob = new Blob([savedBytes.buffer.slice(savedBytes.byteOffset, savedBytes.byteOffset + savedBytes.byteLength) as ArrayBuffer], {
    type: "application/pdf"
  });
  const objectUrl = URL.createObjectURL(blob);

  // Determine file name
  const seekerName = (jobSeeker.nameKor || jobSeeker.name || "구직자").replace(/[^a-zA-Z0-9가-힣_]/g, "");
  const cleanTemplateTitle = templateTitle.replace(/[^a-zA-Z0-9가-힣_]/g, "");
  const todayStr = new Date().toISOString().slice(0, 10).replace(/-/g, "");
  const fileName = `${seekerName}_${cleanTemplateTitle}_${todayStr}.pdf`;

  return {
    pdfBytes: savedBytes,
    blob,
    objectUrl,
    pageCount: pages.length,
    fileName,
    templateKey,
    templateTitle,
    activeVersionId: resolvedMapping.activeVersionId,
    activeVersionNumber: resolvedMapping.activeVersionNumber,
    sourceType: sourceResult.sourceType,
    stats,
    fieldValues,
    signatureUsage,
    hasSignatureField,
    activeSignature
  };
}

export interface SaveJobSeekerPdfToDriveParams {
  jobSeeker: any;
  generatedResult: GeneratedJobSeekerPdfResult;
  customer?: any;
  task?: any;
  updaterProfile?: { uid: string; displayName: string };
  onProgress?: (progressText: string, percent?: number) => void;
  // In case user wants to retry with existing drive upload if firestore write failed
  existingUpload?: {
    driveFileId: string;
    webViewLink: string;
    driveFolderId: string;
  };
}

export interface SaveJobSeekerPdfToDriveResult {
  success: boolean;
  driveFileId: string;
  webViewLink: string;
  driveFolderId: string;
  taskFileRecord?: UnifiedFileRecord;
  reusedDriveUpload?: boolean;
  error?: string;
  stage?: 'FOLDER_PREPARE' | 'DRIVE_UPLOAD' | 'METADATA_SAVE';
  pendingUpload?: {
    driveFileId: string;
    webViewLink: string;
    driveFolderId: string;
  };
}

/**
 * Saves a generated PDF to the job seeker's Google Drive folder and records it in unified task_files.
 * - Reuses existing folder information without unnecessary re-queries.
 * - If metadata recording fails after Drive upload, keeps track of the uploaded Drive file ID so retry will NOT duplicate upload.
 * - Preserves all existing files (OCR originals, etc.) and does not replace or delete them.
 */
export async function saveJobSeekerPdfToDrive(
  params: SaveJobSeekerPdfToDriveParams
): Promise<SaveJobSeekerPdfToDriveResult> {
  const {
    jobSeeker,
    generatedResult,
    customer,
    task,
    updaterProfile,
    onProgress,
    existingUpload
  } = params;

  if (!jobSeeker) {
    throw new Error("구직자 정보가 유효하지 않습니다.");
  }
  if (!generatedResult || !generatedResult.blob) {
    throw new Error("저장할 PDF 데이터가 생성되지 않았습니다.");
  }

  // 1. Resolve / Ensure Job Seeker Drive Folder (reuse existing if already known)
  let targetFolderId = existingUpload?.driveFolderId || jobSeeker.driveFolderId || "";

  if (!targetFolderId) {
    if (onProgress) onProgress("구글 드라이브 구직자 폴더 확인 중...", 10);
    try {
      const customerId = jobSeeker.customerId || customer?.id || "고객";
      const managementNo = jobSeeker.managementNo || task?.managementNo || jobSeeker.id || "TEMP";
      const folderRes = await ensureJobSeekerFolder(
        customerId,
        managementNo,
        {
          name: jobSeeker.name || "",
          nameKor: jobSeeker.nameKor || "",
          contact: jobSeeker.contact || "",
        }
      );

      if (folderRes && folderRes.driveFolderId) {
        targetFolderId = folderRes.driveFolderId;
        // Update job seeker in Firestore if it exists so subsequent operations reuse it
        if (jobSeeker.id) {
          try {
            await updateDoc(doc(db, "foreign_job_seekers", jobSeeker.id), {
              driveFolderId: folderRes.driveFolderId,
              driveFolderName: folderRes.driveFolderName,
              driveFolderWebViewLink: folderRes.driveFolderWebViewLink,
            });
            jobSeeker.driveFolderId = folderRes.driveFolderId;
            jobSeeker.driveFolderName = folderRes.driveFolderName;
            jobSeeker.driveFolderWebViewLink = folderRes.driveFolderWebViewLink;
          } catch (updateErr) {
            console.warn("[JobSeeker PDF Drive] Failed to update seeker folder fields:", updateErr);
          }
        }
      } else {
        throw new Error("구직자 폴더 ID를 획득하지 못했습니다.");
      }
    } catch (folderErr: any) {
      console.error("[JobSeeker PDF Drive] Folder resolution failed:", folderErr);
      return {
        success: false,
        driveFileId: "",
        webViewLink: "",
        driveFolderId: "",
        stage: "FOLDER_PREPARE",
        error: folderErr?.message || "구글 드라이브 구직자 폴더 준비 실패"
      };
    }
  }

  // 2. Upload PDF file to Drive (or reuse existing upload on retry to prevent duplicate upload)
  let driveFileId = existingUpload?.driveFileId || "";
  let webViewLink = existingUpload?.webViewLink || "";
  let reusedDriveUpload = false;

  if (driveFileId) {
    reusedDriveUpload = true;
    if (onProgress) onProgress("기존 드라이브 업로드 파일 재사용 중...", 60);
  } else {
    if (onProgress) onProgress("구글 드라이브에 PDF 업로드 중...", 30);
    try {
      const file = new File([generatedResult.blob], generatedResult.fileName, {
        type: "application/pdf"
      });

      const registryEntry = getPdfTemplateRegistryEntry(generatedResult.templateKey);
      let category = "신청서";
      if (registryEntry?.category === "위임/대행") {
        category = "위임장";
      } else if (registryEntry?.category === "계약/기타") {
        category = "계약서";
      }

      const userName = jobSeeker.nameKor || jobSeeker.name || "구직자";

      const uploadRes = await uploadFileToDrive(
        file,
        category,
        userName,
        (percent) => {
          if (onProgress) onProgress(`드라이브 업로드 중... ${percent}%`, percent);
        },
        undefined,
        undefined,
        targetFolderId
      );

      driveFileId = uploadRes.id;
      webViewLink = uploadRes.webViewLink || "";
    } catch (uploadErr: any) {
      console.error("[JobSeeker PDF Drive] File upload failed:", uploadErr);
      return {
        success: false,
        driveFileId: "",
        webViewLink: "",
        driveFolderId: targetFolderId,
        stage: "DRIVE_UPLOAD",
        error: uploadErr?.message || "구글 드라이브 파일 업로드에 실패했습니다."
      };
    }
  }

  // 3. Save Unified File record with templateId & versionId in Firestore task_files
  if (onProgress) onProgress("통합 파일 관리 및 메타데이터 저장 중...", 85);

  const profile = updaterProfile || {
    uid: auth.currentUser?.uid || "system",
    displayName: auth.currentUser?.displayName || "담당자"
  };

  const versionId =
    generatedResult.activeVersionId ||
    (generatedResult.activeVersionNumber ? `v${generatedResult.activeVersionNumber}` : "v1");

  const registryEntry = getPdfTemplateRegistryEntry(generatedResult.templateKey);
  let fileCategory = "신청서";
  if (registryEntry?.category === "위임/대행") {
    fileCategory = "위임장";
  } else if (registryEntry?.category === "계약/기타") {
    fileCategory = "계약서";
  }

  const payload: UnifiedFilePayload = {
    name: generatedResult.fileName,
    size: generatedResult.blob.size,
    type: "application/pdf",
    data: webViewLink,
    driveFileId: driveFileId,
    driveFolderId: targetFolderId,
    webViewLink: webViewLink,
    category: fileCategory,
    customerId: jobSeeker.customerId || customer?.id || "",
    jobSeekerId: jobSeeker.id || "",
    taskId: jobSeeker.taskId || task?.id || "",
    managementNo: jobSeeker.managementNo || task?.managementNo || "",
    fileScope: "JOB_SEEKER",
    scopeKey: jobSeeker.id ? `JOB_SEEKER:${jobSeeker.id}` : undefined,
    templateId: generatedResult.templateKey,
    versionId: versionId,
    templateTitle: generatedResult.templateTitle,
    activeVersionNumber: generatedResult.activeVersionNumber,
    metadata: {
      templateId: generatedResult.templateKey,
      versionId: versionId,
      activeVersionNumber: generatedResult.activeVersionNumber,
      templateTitle: generatedResult.templateTitle,
      sourceType: generatedResult.sourceType,
      pageCount: generatedResult.pageCount,
      generatedAt: new Date().toISOString(),
      source: "PDF_AUTO_FILL",
      reusedDriveUpload,
      signatureUsage: generatedResult.signatureUsage || null,
    },
    syncStatus: "SYNCED",
    uploadedAt: new Date().toISOString()
  };

  try {
    const taskFileRecord = await addUnifiedFile(payload, profile);
    if (onProgress) onProgress("드라이브 및 메타데이터 저장 완료", 100);

    return {
      success: true,
      driveFileId,
      webViewLink,
      driveFolderId: targetFolderId,
      taskFileRecord,
      reusedDriveUpload
    };
  } catch (firestoreErr: any) {
    console.error("[JobSeeker PDF Drive] Metadata save failed after upload:", firestoreErr);
    // Track orphan for retry so that retry will NOT re-upload to Google Drive
    saveOrphanUploadToLocalStorage(payload, profile);

    return {
      success: false,
      driveFileId,
      webViewLink,
      driveFolderId: targetFolderId,
      stage: "METADATA_SAVE",
      error: `드라이브 업로드는 완료되었으나 메타데이터 저장에 실패했습니다 (${firestoreErr?.message || firestoreErr}). 재시도 시 중복 업로드 없이 즉시 재등록됩니다.`,
      pendingUpload: {
        driveFileId,
        webViewLink,
        driveFolderId: targetFolderId
      }
    };
  }
}
