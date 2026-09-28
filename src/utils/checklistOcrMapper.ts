import { Customer, JobSearchInfo, VisaType } from "../types";
import { normalizeVisaType } from "./visaNormalizer";

export interface ChecklistOcrMappingResult {
  customerUpdates: {
    customerName?: string;
    customerNameKor?: string;
    name?: string;
    nameKor?: string;
    registrationNumber?: string;
    customerGender?: "male" | "female";
    gender?: "male" | "female";
    customerContact?: string;
    contact?: string;
    customerAddress?: string;
    address?: string;
    nationality?: string;
    visaType?: string;
    desiredVisaType?: string;
  };
  jobSearchInfoUpdates: Partial<JobSearchInfo>;
  rawValues: Record<string, string>;
}

/**
 * Parses a name string that may contain both English and Korean names (e.g. "KHATRI PREM BAHADUR (프램)")
 * into distinct English and Korean name components.
 */
export function parseBilingualName(rawName: string): { nameEng: string; nameKor: string; combined: string } {
  if (!rawName) return { nameEng: "", nameKor: "", combined: "" };
  const str = rawName.trim();

  // 1. Check for parentheses or brackets: "ENG (한글)" or "한글 (ENG)" or "(한글) ENG"
  const parenMatch = str.match(/^(.*?)\s*[\(\[\{（〔]([^\)\]\}）〕]+)[\)\]\}）〕]\s*(.*)$/);
  if (parenMatch) {
    const part1 = (parenMatch[1] + " " + parenMatch[3]).trim();
    const part2 = parenMatch[2].trim();

    const isPart1Kor = /[가-힣]/.test(part1);
    const isPart2Kor = /[가-힣]/.test(part2);
    const isPart1Eng = /[a-zA-Z]/.test(part1);
    const isPart2Eng = /[a-zA-Z]/.test(part2);

    if (isPart1Eng && isPart2Kor && !isPart1Kor) {
      return { nameEng: part1, nameKor: part2, combined: str };
    }
    if (isPart2Eng && isPart1Kor && !isPart2Kor) {
      return { nameEng: part2, nameKor: part1, combined: str };
    }
    if (isPart1Eng && !isPart1Kor) {
      return { nameEng: part1, nameKor: part2, combined: str };
    }
    if (isPart2Eng && !isPart2Kor) {
      return { nameEng: part2, nameKor: part1, combined: str };
    }
    if (isPart2Kor) {
      return { nameEng: part1, nameKor: part2, combined: str };
    }
    if (isPart1Kor) {
      return { nameEng: part2, nameKor: part1, combined: str };
    }
  }

  // 2. Check for delimiter like " / " or " , "
  const slashMatch = str.split(/\s*[\/,]\s*/);
  if (slashMatch.length === 2) {
    const p1 = slashMatch[0].trim();
    const p2 = slashMatch[1].trim();
    const isP1Kor = /[가-힣]/.test(p1);
    const isP2Kor = /[가-힣]/.test(p2);
    const isP1Eng = /[a-zA-Z]/.test(p1);
    const isP2Eng = /[a-zA-Z]/.test(p2);

    if (isP1Eng && isP2Kor && !isP1Kor) {
      return { nameEng: p1, nameKor: p2, combined: str };
    }
    if (isP2Eng && isP1Kor && !isP2Kor) {
      return { nameEng: p2, nameKor: p1, combined: str };
    }
  }

  // 3. Fallback: Check if string has both English and Korean characters mixed
  const hasEng = /[a-zA-Z]/.test(str);
  const hasKor = /[가-힣]/.test(str);
  if (hasEng && hasKor) {
    const engMatches = str.match(/[a-zA-Z\s]+/g);
    const korMatches = str.match(/[가-힣\s]+/g);
    const eng = engMatches ? engMatches.join(" ").replace(/\s+/g, " ").trim() : "";
    const kor = korMatches ? korMatches.join(" ").replace(/\s+/g, " ").trim() : "";
    if (eng && kor) {
      return { nameEng: eng, nameKor: kor, combined: str };
    }
  }

  if (hasKor && !hasEng) {
    return { nameEng: "", nameKor: str, combined: str };
  }

  return { nameEng: str, nameKor: "", combined: str };
}

/**
 * Extracts numbers from text (e.g. "165 cm" -> "165", "76 kg" -> "76", "300 만원" -> "300")
 */
export function extractDigits(str: string): string {
  if (!str) return "";
  const match = str.match(/\d+(?:\.\d+)?/);
  return match ? match[0] : str.replace(/[^\d]/g, "");
}

/**
 * Normalizes Korean gender from text/choice
 */
export function mapGender(str: string): "male" | "female" | undefined {
  if (!str) return undefined;
  const s = str.trim().toLowerCase();
  if (s.includes("여") || s.includes("female") || s === "f") return "female";
  if (s.includes("남") || s.includes("male") || s === "m") return "male";
  return undefined;
}

/**
 * Normalizes Marital Status
 */
export function mapMaritalStatus(str: string): "married" | "single" | undefined {
  if (!str) return undefined;
  const s = str.trim();
  if (s.includes("기혼") || s.includes("결혼") || s.includes("배우자") || s.includes("자녀")) return "married";
  if (s.includes("미혼") || s.includes("독신")) return "single";
  return undefined;
}

export function mapEducationLevel(str: string): "high" | "associate" | "bachelor" | "master" | "doctor" | undefined {
  if (!str) return undefined;
  const s = str.trim();
  if (s.includes("박사") || s.toLowerCase().includes("doctor") || s.toLowerCase().includes("phd")) return "doctor";
  if (s.includes("석사") || s.toLowerCase().includes("master")) return "master";
  if (s.includes("전문학사") || s.includes("전문대") || s.includes("전문학위") || s.includes("전문대학") || s.toLowerCase().includes("associate")) return "associate";
  if (s.includes("학사") || s.includes("대학교") || s.includes("대학") || s.toLowerCase().includes("bachelor")) return "bachelor";
  if (s.includes("고졸") || s.includes("고등학교") || s.includes("중졸") || s.toLowerCase().includes("high")) return "high";
  return undefined;
}

/**
 * Formats Education level to standard Korean name
 */
export function formatEducationLevel(edu?: string): string {
  if (!edu) return "";
  const s = edu.trim();
  switch (s.toLowerCase()) {
    case "high":
    case "highschool":
    case "고졸":
    case "고등학교 졸업":
    case "고등학교":
      return "고졸";
    case "associate":
    case "junior_college":
    case "전문학사":
    case "전문대":
    case "전문대학":
    case "전문대졸":
      return "전문학사";
    case "bachelor":
    case "university":
    case "학사":
    case "대학교 졸업":
    case "대학교":
    case "대졸":
      return "학사";
    case "master":
    case "graduate_master":
    case "석사":
    case "대학원 석사":
    case "대학원":
      return "석사";
    case "doctor":
    case "phd":
    case "박사":
    case "대학원 박사":
      return "박사";
    default:
      return s;
  }
}

/**
 * Normalizes Driver License
 */
export function mapDriverLicense(str: string): "yes" | "no" | undefined {
  if (!str) return undefined;
  const s = str.trim();
  if (s.includes("유") || s.includes("있음") || s.toUpperCase() === "O" || s.toLowerCase() === "yes") return "yes";
  if (s.includes("무") || s.includes("없음") || s.toUpperCase() === "X" || s.toLowerCase() === "no") return "no";
  return undefined;
}

/**
 * Normalizes Korean Speaking Level
 */
export function mapKoreanLevel(str: string): "high" | "mid" | "low" | undefined {
  if (!str) return undefined;
  const s = str.trim();
  if (s.includes("상") || s.includes("high") || s.includes("능숙")) return "high";
  if (s.includes("중") || s.includes("mid") || s.includes("보통")) return "mid";
  if (s.includes("하") || s.includes("low") || s.includes("기초")) return "low";
  return undefined;
}

/**
 * Normalizes Day/Night Shift
 */
export function mapDayNightShift(str: string): "day" | "night" | "none" | undefined {
  if (!str) return undefined;
  const s = str.trim();
  if (s.includes("주/야") || s.includes("관계없음") || s.includes("무관") || s.includes("모두")) return "none";
  if (s.includes("야") || s.includes("야간")) return "night";
  if (s.includes("주") || s.includes("주간")) return "day";
  return undefined;
}

/**
 * Normalizes Rotation Shift
 */
export function mapRotationShift(str: string): "possible" | "impossible" | undefined {
  if (!str) return undefined;
  const s = str.trim();
  if (s.includes("가능") || s.toUpperCase() === "O" || s.toLowerCase() === "yes") return "possible";
  if (s.includes("불가") || s.includes("불가능") || s.toUpperCase() === "X" || s.toLowerCase() === "no") return "impossible";
  return undefined;
}

/**
 * Normalizes Dormitory
 */
export function mapDormitory(str: string): "yes" | "no" | "none" | undefined {
  if (!str) return undefined;
  const s = str.trim();
  if (s.includes("관계없음") || s.includes("무관")) return "none";
  if (s.includes("희망") || s.includes("유") || s.toUpperCase() === "O" || s.toLowerCase() === "yes") return "yes";
  if (s.includes("불필요") || s.includes("무") || s.toUpperCase() === "X" || s.toLowerCase() === "no") return "no";
  return undefined;
}

/**
 * Parse Date range string like "2024.01.25 ~ 2025.02.01" or "2024-01-25 ~ 재직중"
 */
export function parseDateRange(str: string): { startDate?: string; endDate?: string } {
  if (!str) return {};
  const parts = str.split(/~|-|to/i).map(s => s.trim());
  const formatDate = (val: string) => {
    const m = val.match(/(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})/);
    if (m) {
      return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
    }
    return undefined;
  };

  const startDate = parts[0] ? formatDate(parts[0]) : undefined;
  const endDate = parts[1] ? formatDate(parts[1]) : undefined;
  return { startDate, endDate };
}

/**
 * Extracts the expiration date from a job seeking period string.
 * If formatted as "YYYY.MM.DD ~ YYYY.MM.DD", extracts the end/expiry date after the tilde (~).
 */
export function extractJobSeekingExpiryDate(str: string): string {
  if (!str) return "";
  const cleaned = str.trim();
  
  if (cleaned.includes("~") || cleaned.toLowerCase().includes(" to ")) {
    const parts = cleaned.split(/~| to /i);
    const lastPart = parts[parts.length - 1].trim();
    return formatSingleDate(lastPart) || lastPart;
  }
  return formatSingleDate(cleaned) || cleaned;
}

function formatSingleDate(val: string): string {
  if (!val) return "";
  const m = val.match(/(\d{4})[.\-/년\s]+(\d{1,2})[.\-/월\s]+(\d{1,2})/);
  if (m) {
    return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
  }
  return val;
}

/**
 * Converts OCR dictionary into customer fields and JobSearchInfo object
 */
export function mapChecklistOcrToJobSearchInfo(
  ocrValues: Record<string, string>,
  selectedFieldKeys: Set<string>,
  existingJobSearchInfo?: JobSearchInfo,
  visaTypes?: VisaType[]
): ChecklistOcrMappingResult {
  const customerUpdates: ChecklistOcrMappingResult["customerUpdates"] = {};
  const jobSearchInfoUpdates: Partial<JobSearchInfo> = {
    ...existingJobSearchInfo,
    koreanLevel: {
      topik: existingJobSearchInfo?.koreanLevel?.topik || "",
      kiip: existingJobSearchInfo?.koreanLevel?.kiip || "",
      general: existingJobSearchInfo?.koreanLevel?.general,
    },
    prevWorkplace1: {
      ...existingJobSearchInfo?.prevWorkplace1,
    },
    prevWorkplace2: {
      ...existingJobSearchInfo?.prevWorkplace2,
    },
    desiredJobConditions: {
      ...existingJobSearchInfo?.desiredJobConditions,
      mealsProvided: {
        ...existingJobSearchInfo?.desiredJobConditions?.mealsProvided,
      },
      holidays: {
        ...existingJobSearchInfo?.desiredJobConditions?.holidays,
      },
    },
  };

  const isSelected = (key: string) => selectedFieldKeys.has(key) && (ocrValues[key] !== undefined && ocrValues[key] !== "");

  // 1. Personal & Stay
  if (isSelected("customerName")) {
    const rawVal = ocrValues["customerName"].trim();
    const { nameEng, nameKor } = parseBilingualName(rawVal);
    
    // 성명(영문) / customerName / name
    customerUpdates.customerName = nameEng || rawVal;
    customerUpdates.name = nameEng || rawVal;

    // 성명(한글) / customerNameKor / nameKor
    if (nameKor) {
      customerUpdates.customerNameKor = nameKor;
      customerUpdates.nameKor = nameKor;
    }

    // 위임인 성명(delegatorName) 연동
    if (!isSelected("delegatorName")) {
      jobSearchInfoUpdates.delegatorName = nameEng || rawVal;
    }
  }

  if (isSelected("registrationNumber")) {
    const val = ocrValues["registrationNumber"].trim();
    customerUpdates.registrationNumber = val;
  }

  if (isSelected("nationality")) {
    const val = ocrValues["nationality"].trim();
    customerUpdates.nationality = val;
  }

  if (isSelected("customerGender")) {
    const g = mapGender(ocrValues["customerGender"]);
    if (g) {
      customerUpdates.customerGender = g;
      customerUpdates.gender = g;
    }
  }

  if (isSelected("customerContact")) {
    const val = ocrValues["customerContact"].trim();
    customerUpdates.customerContact = val;
    customerUpdates.contact = val;
  }

  if (isSelected("customerAddress")) {
    const val = ocrValues["customerAddress"].trim();
    customerUpdates.customerAddress = val;
    customerUpdates.address = val;
  }

  if (isSelected("currentVisa")) {
    const val = ocrValues["currentVisa"].trim();
    const normalized = normalizeVisaType(val, visaTypes);
    customerUpdates.visaType = normalized;
  }

  // 2. Physical & Header
  if (isSelected("bodyHeight")) {
    const digits = extractDigits(ocrValues["bodyHeight"]);
    jobSearchInfoUpdates.height = digits || ocrValues["bodyHeight"].trim();
  }

  if (isSelected("bodyWeight")) {
    const digits = extractDigits(ocrValues["bodyWeight"]);
    jobSearchInfoUpdates.weight = digits || ocrValues["bodyWeight"].trim();
  }

  if (isSelected("targetVisa")) {
    const val = ocrValues["targetVisa"].trim();
    const normalized = normalizeVisaType(val, visaTypes);
    customerUpdates.desiredVisaType = normalized;
    jobSearchInfoUpdates.desiredVisaType = normalized;
  }

  if (isSelected("marriageStatus")) {
    const m = mapMaritalStatus(ocrValues["marriageStatus"]);
    if (m) jobSearchInfoUpdates.maritalStatus = m;
  }

  if (isSelected("education")) {
    const edu = mapEducationLevel(ocrValues["education"]);
    if (edu) jobSearchInfoUpdates.educationLevel = edu;
  }

  if (isSelected("schoolName")) {
    jobSearchInfoUpdates.finalSchoolName = ocrValues["schoolName"].trim();
  }

  if (isSelected("stayPeriod")) {
    jobSearchInfoUpdates.residencePeriod = ocrValues["stayPeriod"].trim();
  }

  if (isSelected("drivingLicense")) {
    const dl = mapDriverLicense(ocrValues["drivingLicense"]);
    if (dl) jobSearchInfoUpdates.hasDriverLicense = dl;
  }

  if (isSelected("certificates")) {
    jobSearchInfoUpdates.certifications = ocrValues["certificates"].trim();
  }

  if (isSelected("jobSeekingPeriod")) {
    const rawVal = ocrValues["jobSeekingPeriod"].trim();
    const expiryDate = extractJobSeekingExpiryDate(rawVal);
    (jobSearchInfoUpdates as any).jobSeekExpiryDate = expiryDate;
    (jobSearchInfoUpdates as any).jobSeekingPeriod = rawVal;
  }

  // Korean
  if (isSelected("koreanTopik")) {
    const topikDigit = extractDigits(ocrValues["koreanTopik"]);
    jobSearchInfoUpdates.koreanLevel!.topik = topikDigit || ocrValues["koreanTopik"].trim();
  }

  if (isSelected("koreanKiip")) {
    const kiipDigit = extractDigits(ocrValues["koreanKiip"]);
    jobSearchInfoUpdates.koreanLevel!.kiip = kiipDigit || ocrValues["koreanKiip"].trim();
  }

  if (isSelected("koreanLevel")) {
    const kl = mapKoreanLevel(ocrValues["koreanLevel"]);
    if (kl) jobSearchInfoUpdates.koreanLevel!.general = kl;
  }

  // 3. Prev Workplace 1
  if (isSelected("prevCompany1_name")) {
    jobSearchInfoUpdates.prevWorkplace1!.companyName = ocrValues["prevCompany1_name"].trim();
  }
  if (isSelected("prevCompany1_ceo")) {
    jobSearchInfoUpdates.prevWorkplace1!.representative = ocrValues["prevCompany1_ceo"].trim();
  }
  if (isSelected("prevCompany1_job")) {
    jobSearchInfoUpdates.prevWorkplace1!.jobRole = ocrValues["prevCompany1_job"].trim();
  }
  if (isSelected("prevCompany1_phone")) {
    jobSearchInfoUpdates.prevWorkplace1!.contact = ocrValues["prevCompany1_phone"].trim();
  }
  if (isSelected("prevCompany1_period")) {
    const periodRaw = ocrValues["prevCompany1_period"].trim();
    jobSearchInfoUpdates.prevWorkplace1!.period = periodRaw;
    const { startDate, endDate } = parseDateRange(periodRaw);
    if (startDate) jobSearchInfoUpdates.prevWorkplace1!.startDate = startDate;
    if (endDate) jobSearchInfoUpdates.prevWorkplace1!.endDate = endDate;
  }
  if (isSelected("prevCompany1_wage")) {
    const digits = extractDigits(ocrValues["prevCompany1_wage"]);
    jobSearchInfoUpdates.prevWorkplace1!.salary = digits || ocrValues["prevCompany1_wage"].trim();
  }
  if (isSelected("prevCompany1_location")) {
    jobSearchInfoUpdates.prevWorkplace1!.location = ocrValues["prevCompany1_location"].trim();
  }

  // 4. Prev Workplace 2
  if (isSelected("prevCompany2_name")) {
    jobSearchInfoUpdates.prevWorkplace2!.companyName = ocrValues["prevCompany2_name"].trim();
  }
  if (isSelected("prevCompany2_ceo")) {
    jobSearchInfoUpdates.prevWorkplace2!.representative = ocrValues["prevCompany2_ceo"].trim();
  }
  if (isSelected("prevCompany2_job")) {
    jobSearchInfoUpdates.prevWorkplace2!.jobRole = ocrValues["prevCompany2_job"].trim();
  }
  if (isSelected("prevCompany2_phone")) {
    jobSearchInfoUpdates.prevWorkplace2!.contact = ocrValues["prevCompany2_phone"].trim();
  }
  if (isSelected("prevCompany2_period")) {
    const periodRaw = ocrValues["prevCompany2_period"].trim();
    jobSearchInfoUpdates.prevWorkplace2!.period = periodRaw;
    const { startDate, endDate } = parseDateRange(periodRaw);
    if (startDate) jobSearchInfoUpdates.prevWorkplace2!.startDate = startDate;
    if (endDate) jobSearchInfoUpdates.prevWorkplace2!.endDate = endDate;
  }
  if (isSelected("prevCompany2_wage")) {
    const digits = extractDigits(ocrValues["prevCompany2_wage"]);
    jobSearchInfoUpdates.prevWorkplace2!.salary = digits || ocrValues["prevCompany2_wage"].trim();
  }
  if (isSelected("prevCompany2_location")) {
    jobSearchInfoUpdates.prevWorkplace2!.location = ocrValues["prevCompany2_location"].trim();
  }

  // 5. Desired Job Conditions
  if (isSelected("desiredJob")) {
    jobSearchInfoUpdates.desiredJobConditions!.desiredJobType = ocrValues["desiredJob"].trim();
  }
  if (isSelected("desiredLocation")) {
    jobSearchInfoUpdates.desiredJobConditions!.desiredWorkArea = ocrValues["desiredLocation"].trim();
  }
  if (isSelected("desiredSalary")) {
    const digits = extractDigits(ocrValues["desiredSalary"]);
    jobSearchInfoUpdates.desiredJobConditions!.desiredSalary = digits || ocrValues["desiredSalary"].trim();
  }
  if (isSelected("desiredBonus")) {
    jobSearchInfoUpdates.desiredJobConditions!.desiredBonus = ocrValues["desiredBonus"].trim();
  }
  if (isSelected("workDays")) {
    const val = extractDigits(ocrValues["workDays"]) || ocrValues["workDays"].replace(/[^0-9]/g, "");
    jobSearchInfoUpdates.desiredJobConditions!.workDaysPerWeek = val;
  }
  if (isSelected("workShift")) {
    const shift = mapDayNightShift(ocrValues["workShift"]);
    if (shift) jobSearchInfoUpdates.desiredJobConditions!.dayNightShift = shift;
  }
  if (isSelected("shiftRotation")) {
    const rot = mapRotationShift(ocrValues["shiftRotation"]);
    if (rot) jobSearchInfoUpdates.desiredJobConditions!.rotationShift = rot;
  }
  if (isSelected("mealsProvided")) {
    const raw = ocrValues["mealsProvided"].trim();
    jobSearchInfoUpdates.desiredJobConditions!.mealsProvided = {
      breakfast: raw.includes("조식") || raw.includes("아침"),
      lunch: raw.includes("중식") || raw.includes("점심"),
      dinner: raw.includes("석식") || raw.includes("저녁"),
    };
  }
  if (isSelected("dormitory")) {
    const dorm = mapDormitory(ocrValues["dormitory"]);
    if (dorm) jobSearchInfoUpdates.desiredJobConditions!.dormitoryStatus = dorm;
  }
  if (isSelected("holidayPreference")) {
    const raw = ocrValues["holidayPreference"].trim();
    const isSun = raw.includes("일요일") || raw.includes("일");
    const isSatWeekly = raw.includes("매주") && raw.includes("토");
    const isSatBiweekly = raw.includes("격주") && raw.includes("토");
    const isHoliday = raw.includes("공휴일") || raw.includes("국경일");
    const isPaid = raw.includes("유급");
    const isUnpaid = raw.includes("무급");

    jobSearchInfoUpdates.desiredJobConditions!.holidays = {
      sunday: isSun,
      weeklySaturday: isSatWeekly,
      biweeklySaturday: isSatBiweekly,
      holiday: isHoliday,
      holidayType: isPaid ? "paid" : isUnpaid ? "unpaid" : undefined,
      other: raw.includes("기타") ? raw : undefined,
    };
  }

  // 6. Special notes
  if (isSelected("specialNotes")) {
    jobSearchInfoUpdates.specialNotes = ocrValues["specialNotes"].trim();
  }

  // Sync careers array if prevWorkplace1 or prevWorkplace2 have data
  const currentCareers = existingJobSearchInfo?.careers ? [...existingJobSearchInfo.careers] : [];
  if (jobSearchInfoUpdates.prevWorkplace1?.companyName) {
    const idx1 = currentCareers.findIndex(c => c.sourceId === "prevWorkplace1");
    const item1 = {
      id: idx1 >= 0 ? currentCareers[idx1].id : `c-prev1-${Date.now()}`,
      companyName: jobSearchInfoUpdates.prevWorkplace1.companyName,
      jobRole: jobSearchInfoUpdates.prevWorkplace1.jobRole,
      startDate: jobSearchInfoUpdates.prevWorkplace1.startDate,
      endDate: jobSearchInfoUpdates.prevWorkplace1.endDate,
      sourceId: "prevWorkplace1",
    };
    if (idx1 >= 0) currentCareers[idx1] = item1;
    else currentCareers.unshift(item1);
  }

  if (jobSearchInfoUpdates.prevWorkplace2?.companyName) {
    const idx2 = currentCareers.findIndex(c => c.sourceId === "prevWorkplace2");
    const item2 = {
      id: idx2 >= 0 ? currentCareers[idx2].id : `c-prev2-${Date.now()}`,
      companyName: jobSearchInfoUpdates.prevWorkplace2.companyName,
      jobRole: jobSearchInfoUpdates.prevWorkplace2.jobRole,
      startDate: jobSearchInfoUpdates.prevWorkplace2.startDate,
      endDate: jobSearchInfoUpdates.prevWorkplace2.endDate,
      sourceId: "prevWorkplace2",
    };
    if (idx2 >= 0) currentCareers[idx2] = item2;
    else currentCareers.push(item2);
  }

  jobSearchInfoUpdates.careers = currentCareers;

  return {
    customerUpdates,
    jobSearchInfoUpdates,
    rawValues: ocrValues,
  };
}
