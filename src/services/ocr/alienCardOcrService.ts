import { preprocessImage } from "./imagePreprocessing";
import { runOcrOnImage, OcrProgressUpdate } from "./ocrWorkerService";

export interface AlienCardOcrResult {
  ocrStatus: "completed" | "needs_review" | "failed";
  ocrData: {
    fullName?: string;
    birthDate?: string;
    nationality?: string;
    alienRegistrationNumber?: string;
    gender?: string;
    visaType?: string;
    stayExpiryDate?: string;
    cardIssueDate?: string;
    rawText?: string;
  };
  ocrConfidence: number;
  validationErrors: string[];
}

// Common Korean/English Nationality Mapping
const COMMON_NATIONALITIES = [
  { ko: "중국", en: "CHINA" },
  { ko: "베트남", en: "VIETNAM" },
  { ko: "미국", en: "USA" },
  { ko: "우즈베키스탄", en: "UZBEKISTAN" },
  { ko: "필리핀", en: "PHILIPPINES" },
  { ko: "캄보디아", en: "CAMBODIA" },
  { ko: "태국", en: "THAILAND" },
  { ko: "인도네시아", en: "INDONESIA" },
  { ko: "몽골", en: "MONGOLIA" },
  { ko: "러시아", en: "RUSSIA" },
  { ko: "네팔", en: "NEPAL" },
  { ko: "미얀마", en: "MYANMAR" },
  { ko: "일본", en: "JAPAN" },
  { ko: "캐나다", en: "CANADA" },
  { ko: "대만", en: "TAIWAN" },
];

// Common Visa types
const COMMON_VISAS = [
  "F-4", "F-5", "F-6", "E-7", "D-2", "D-4", "H-2", "E-9", "F-1", "F-2", "F-3", "G-1", "C-3", "E-1", "E-2", "E-3", "E-4", "E-5", "D-8", "D-9"
];

/**
 * Service to process Alien Registration Card OCR
 */
export async function processAlienCardOcr(
  file: File,
  onProgress?: (step: string, progress: number) => void
): Promise<AlienCardOcrResult> {
  try {
    // Step 1: Preprocessing
    onProgress?.("이미지 전처리 중...", 0.05);
    const preproc = await preprocessImage(file, { isPassport: false });
    
    // Step 2: OCR with Korean and English
    onProgress?.("외국인등록증 문자 인식 중 (한국어+영어)...", 0.15);
    const progressCallback = (update: OcrProgressUpdate) => {
      onProgress?.(update.status, update.progress);
    };
    
    const rawText = await runOcrOnImage(preproc.preprocessedBlob, "kor+eng", progressCallback);
    
    // Revoke object URLs to avoid memory leaks
    if (preproc.preprocessedUrl) URL.revokeObjectURL(preproc.preprocessedUrl);
    if (preproc.originalUrl) URL.revokeObjectURL(preproc.originalUrl);
    
    const validationErrors: string[] = [];
    
    // Step 3: Parse Fields from Raw Text
    const ocrData: AlienCardOcrResult["ocrData"] = {};
    
    // 1. Alien Registration Number
    // Pattern: XXXXXX - XXXXXXX or XXXXXX-XXXXXXX
    const regNoMatch = rawText.match(/(\d{6})\s*[-—–]\s*(\d{7})|(\d{13})/);
    if (regNoMatch) {
      if (regNoMatch[1] && regNoMatch[2]) {
        ocrData.alienRegistrationNumber = `${regNoMatch[1]}-${regNoMatch[2]}`;
      } else {
        const rawNum = regNoMatch[3];
        ocrData.alienRegistrationNumber = `${rawNum.slice(0, 6)}-${rawNum.slice(6)}`;
      }
      
      // Extract Birth Date from registration number: YYMMDD
      const birthYYMMDD = ocrData.alienRegistrationNumber.slice(0, 6);
      const yy = parseInt(birthYYMMDD.slice(0, 2), 10);
      const mm = birthYYMMDD.slice(2, 4);
      const dd = birthYYMMDD.slice(4, 6);
      
      // Determine century based on the 7th digit (first digit after '-')
      const genderDigit = ocrData.alienRegistrationNumber.charAt(7);
      
      if (["1", "3", "5", "7"].includes(genderDigit)) {
        ocrData.gender = "M";
      } else if (["2", "4", "6", "8"].includes(genderDigit)) {
        ocrData.gender = "F";
      }

      let century = 1900;
      if (genderDigit === "1" || genderDigit === "2" || genderDigit === "5" || genderDigit === "6") {
        century = 1900;
      } else if (genderDigit === "3" || genderDigit === "4" || genderDigit === "7" || genderDigit === "8") {
        century = 2000;
      } else {
        // Fallback standard heuristic
        const currentYear = new Date().getFullYear();
        century = yy <= currentYear % 100 ? 2000 : 1900;
      }
      ocrData.birthDate = `${century + yy}-${mm}-${dd}`;
    } else {
      validationErrors.push("외국인등록번호를 인식하지 못했습니다.");
    }
    
    // 2. Visa Type (체류자격)
    // Scan raw text for common visas
    let detectedVisa = "";
    for (const visa of COMMON_VISAS) {
      const escapedVisa = visa.replace("-", "\\s*[-–—]?\\s*");
      const regex = new RegExp(`\\b${escapedVisa}\\b`, "i");
      if (regex.test(rawText)) {
        detectedVisa = visa;
        break;
      }
    }
    // Fallback pattern if not in our common list
    if (!detectedVisa) {
      const generalVisaMatch = rawText.match(/\b([A-Z])\s*[-–—]?\s*(\d)\b/i);
      if (generalVisaMatch) {
        detectedVisa = `${generalVisaMatch[1].toUpperCase()}-${generalVisaMatch[2]}`;
      }
    }
    if (detectedVisa) {
      ocrData.visaType = detectedVisa;
    } else {
      validationErrors.push("체류자격(비자)을 인식하지 못했습니다.");
    }
    
    // 3. Dates parsing: Expiry Date & Issue Date
    // Match date patterns like YYYY.MM.DD, YYYY. MM. DD, YYYY-MM-DD
    const dateRegex = /(19|20)\d{2}[.\s-]+(0[1-9]|1[0-2])[.\s-]+(0[1-9]|[12]\d|3[01])/g;
    const foundDates: string[] = [];
    let dMatch;
    while ((dMatch = dateRegex.exec(rawText)) !== null) {
      const year = dMatch[1] + dMatch[0].slice(2, 4); // handle full 4-digit year
      const month = dMatch[2];
      const day = dMatch[3];
      const normalizedDate = `${dMatch[1]}${dMatch[0].replace(/[^0-9]/g, "").slice(2, 8).replace(/(\d{2})(\d{2})$/, "-$1-$2")}`;
      
      // Clean normalizedDate format to YYYY-MM-DD
      const cleanedDate = normalizedDate.replace(/\s/g, "");
      if (cleanedDate.length === 10 && !foundDates.includes(cleanedDate)) {
        foundDates.push(cleanedDate);
      }
    }
    
    if (foundDates.length > 0) {
      const todayStr = new Date().toISOString().split("T")[0];
      
      // Sort dates
      // Future dates are highly likely Stay Expiry Date
      const futureDates = foundDates.filter((d) => d > todayStr);
      const pastDates = foundDates.filter((d) => d <= todayStr);
      
      if (futureDates.length > 0) {
        ocrData.stayExpiryDate = futureDates[0];
      }
      
      if (pastDates.length > 0) {
        // Issue date is typically in the past, but recent (e.g. within 10 years). BirthDate is also in past.
        // If birthdate was already extracted, the remaining past date is likely Card Issue Date
        const birthDateFormatted = ocrData.birthDate;
        const potentialIssueDates = pastDates.filter((d) => d !== birthDateFormatted);
        if (potentialIssueDates.length > 0) {
          // Sort descending, issue date is likely more recent than any other past date
          potentialIssueDates.sort((a, b) => b.localeCompare(a));
          ocrData.cardIssueDate = potentialIssueDates[0];
        } else {
          ocrData.cardIssueDate = pastDates[0];
        }
      }
    }
    
    if (!ocrData.stayExpiryDate) {
      validationErrors.push("체류기간 만료일을 인식하지 못했습니다.");
    }
    
    // 4. Nationality
    let detectedNationality = "";
    for (const nat of COMMON_NATIONALITIES) {
      if (rawText.includes(nat.ko) || rawText.toUpperCase().includes(nat.en)) {
        detectedNationality = nat.ko; // Prefer Korean name for consistency with system
        break;
      }
    }
    if (detectedNationality) {
      ocrData.nationality = detectedNationality;
    } else {
      // Search for any Country/Nationality label line
      const lines = rawText.split("\n");
      for (const line of lines) {
        if (line.includes("국적") || line.toUpperCase().includes("NATIONALITY") || line.toUpperCase().includes("COUNTRY")) {
          const cleanedLine = line.replace(/국적|NATIONALITY|COUNTRY|[:;]/gi, "").trim();
          if (cleanedLine && cleanedLine.length >= 2 && cleanedLine.length <= 15) {
            detectedNationality = cleanedLine;
            break;
          }
        }
      }
      if (detectedNationality) {
        ocrData.nationality = detectedNationality;
      } else {
        validationErrors.push("국적을 인식하지 못했습니다.");
      }
    }
    
    // 5. Name (성명)
    // Name is usually after "성명" or "Name", in English (all uppercase, space separated)
    let detectedName = "";
    const lines = rawText.split("\n");
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (line.includes("성명") || line.toUpperCase().includes("NAME")) {
        // Check current line first
        let cleaned = line.replace(/성명|NAME|[:;]/gi, "").trim();
        // Keep only alphabetic characters and spaces (since foreign registration card names are usually uppercase English)
        cleaned = cleaned.replace(/[^A-Za-z\s]/g, "").trim();
        if (cleaned.length >= 3) {
          detectedName = cleaned.toUpperCase();
          break;
        }
        // If not on current line, look at next line
        if (i + 1 < lines.length) {
          let nextLineCleaned = lines[i + 1].replace(/[^A-Za-z\s]/g, "").trim();
          if (nextLineCleaned.length >= 3) {
            detectedName = nextLineCleaned.toUpperCase();
            break;
          }
        }
      }
    }
    
    // Fallback: look for any line that is purely uppercase words (>= 2 words)
    if (!detectedName) {
      for (const line of lines) {
        const trimmed = line.trim();
        if (/^[A-Z\s]{4,25}$/.test(trimmed) && trimmed.includes(" ") && !trimmed.includes("NAME")) {
          detectedName = trimmed;
          break;
        }
      }
    }
    
    if (detectedName) {
      ocrData.fullName = detectedName;
    } else {
      validationErrors.push("성명을 인식하지 못했습니다.");
    }
    
    const ocrStatus = validationErrors.length === 0 ? "completed" : "needs_review";
    const ocrConfidence = validationErrors.length === 0 ? 85 : 45;
    
    return {
      ocrStatus,
      ocrData,
      ocrConfidence,
      validationErrors,
    };
  } catch (err) {
    console.error("Alien Card OCR processing failed:", err);
    return {
      ocrStatus: "failed",
      ocrData: {},
      ocrConfidence: 0,
      validationErrors: [err instanceof Error ? err.message : "알 수 없는 전처리/OCR 처리 오류"],
    };
  }
}

export interface AlienCardBackOcrResult {
  ocrStatus: "completed" | "needs_review" | "failed";
  ocrData: {
    stayPeriodTable?: string[];
    addressHistoryTable?: string[];
    rawText?: string;
  };
  ocrConfidence: number;
  validationErrors: string[];
}

export async function processAlienCardBackOcr(
  file: File,
  onProgress?: (step: string, progress: number) => void
): Promise<AlienCardBackOcrResult> {
  try {
    onProgress?.("뒷면 이미지 전처리 중...", 0.05);
    const preproc = await preprocessImage(file, { isPassport: false });
    
    onProgress?.("뒷면 문자 인식 중 (한국어+영어)...", 0.15);
    const progressCallback = (update: OcrProgressUpdate) => {
      onProgress?.(update.status, update.progress);
    };
    
    const rawText = await runOcrOnImage(preproc.preprocessedBlob, "kor+eng", progressCallback);
    
    if (preproc.preprocessedUrl) URL.revokeObjectURL(preproc.preprocessedUrl);
    if (preproc.originalUrl) URL.revokeObjectURL(preproc.originalUrl);
    
    const ocrData: AlienCardBackOcrResult["ocrData"] = {
      stayPeriodTable: [],
      addressHistoryTable: [],
      rawText
    };
    
    const validationErrors: string[] = [];
    
    // Naive table extraction: separate by lines
    const lines = rawText.split("\n").map(l => l.trim()).filter(l => l.length > 0);
    
    let currentTable: "stay" | "address" | null = null;
    
    for (const line of lines) {
      if (line.includes("체류기간") || line.includes("허가일자") || line.includes("만료일자")) {
        currentTable = "stay";
        continue;
      }
      if (line.includes("체류지") || line.includes("변경일자") || line.includes("신고일자")) {
        currentTable = "address";
        continue;
      }
      
      if (currentTable === "stay") {
        if (/\d/.test(line)) {
          ocrData.stayPeriodTable?.push(line);
        }
      } else if (currentTable === "address") {
        if (/\d/.test(line) || /[가-힣]/.test(line)) {
          ocrData.addressHistoryTable?.push(line);
        }
      }
    }
    
    return {
      ocrStatus: "completed",
      ocrData,
      ocrConfidence: 80,
      validationErrors
    };
  } catch (err) {
    console.error("Alien Card Back OCR failed:", err);
    return {
      ocrStatus: "failed",
      ocrData: {},
      ocrConfidence: 0,
      validationErrors: [err instanceof Error ? err.message : "알 수 없는 전처리/OCR 처리 오류"],
    };
  }
}
