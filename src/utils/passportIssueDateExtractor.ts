import { normalizeBirthDate } from "../lib/utils";

// Centralized, maintainable list of issue-date label aliases
export const ISSUE_LABELS = [
  "date of issue",
  "date of issuance",
  "issued on",
  "issue date",
  "발급일",
  "발급일자",
  "签发日期",
  "簽發日期",
  "發照日期",
  "发照日期",
  "签发",
  "簽發",
  "ngay cap",
  "date de delivrance",
  "fecha de expedicion",
  "fecha de emision",
  "дата выдачи"
];

// Centralized list of expiration-date label aliases to explicitly distinguish them
export const EXPIRY_LABELS = [
  "date of expiry",
  "date of expiration",
  "expiry date",
  "valid until",
  "만료일",
  "有效期至",
  "有效期限",
  "ngay het han",
  "date d expiration",
  "fecha de caducidad"
];

// Centralized list of birth-date labels to avoid matching birth date as issue date
export const BIRTH_LABELS = [
  "date of birth",
  "birth date",
  "出生日期",
  "생년월일"
];

const MONTH_MAP: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12
};

/**
 * Normalizes text for label comparison: case, repeated whitespace, common punctuation, and diacritics.
 */
export function cleanLabelText(text: string): string {
  if (!text) return "";
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // Remove diacritics
    .replace(/[:.,\-/]/g, " ")       // Remove common punctuation
    .replace(/\s+/g, " ")            // Normalize spaces
    .trim();
}

/**
 * Perform field-specific OCR corrections on a numeric string component (e.g. O -> 0, I -> 1).
 */
function correctNumericString(s: string): { value: string; corrected: boolean } {
  let corrected = false;
  const replaced = s.replace(/[Oo]/g, () => {
    corrected = true;
    return "0";
  }).replace(/[IiLl]/g, () => {
    corrected = true;
    return "1";
  });
  return { value: replaced, corrected };
}

/**
 * Parse a month abbreviation to month number (1-12).
 */
function parseMonthAbbreviation(mStr: string): number | null {
  const cleanStr = mStr.toLowerCase().replace(/[^a-z]/g, "");
  return MONTH_MAP[cleanStr] || null;
}

interface ParsedDateResult {
  formatted: string; // YYYY-MM-DD
  usedCorrection: boolean;
}

/**
 * Attempt to parse a potential date string using multiple patterns.
 */
export function parseDateString(text: string): ParsedDateResult | null {
  const cleanText = text.trim();
  if (!cleanText) return null;

  // Pattern C: Day MonthName Year (e.g., 17 JAN 2019, 17 JAN. 2019)
  // MonthName can be case-insensitive.
  const patCMatch = cleanText.match(/^([0-9OoilL]{1,2})[\s/|\\.-]+(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|SEPT|OCT|NOV|DEC)\.?[\s/|\\.-]+([0-9OoilL]{4})$/i);
  if (patCMatch) {
    const dayCorr = correctNumericString(patCMatch[1]);
    const monthNum = parseMonthAbbreviation(patCMatch[2]);
    const yearCorr = correctNumericString(patCMatch[3]);

    if (monthNum !== null) {
      const d = parseInt(dayCorr.value, 10);
      const y = parseInt(yearCorr.value, 10);
      if (isValidRealDate(y, monthNum, d)) {
        return {
          formatted: `${y}-${String(monthNum).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
          usedCorrection: dayCorr.corrected || yearCorr.corrected,
        };
      }
    }
  }

  // Pattern A: Year Month Day (e.g. 2019-01-17, 2019.01.17, 2019/01/17, 2019年01월17일)
  const patAMatch = cleanText.match(/^([0-9OoilL]{4})[-./년年\s]+([0-9OoilL]{1,2})[-./월月\s]+([0-9OoilL]{1,2})(?:일日)?$/i);
  if (patAMatch) {
    const yearCorr = correctNumericString(patAMatch[1]);
    const monthCorr = correctNumericString(patAMatch[2]);
    const dayCorr = correctNumericString(patAMatch[3]);

    const y = parseInt(yearCorr.value, 10);
    const m = parseInt(monthCorr.value, 10);
    const d = parseInt(dayCorr.value, 10);

    if (isValidRealDate(y, m, d)) {
      return {
        formatted: `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
        usedCorrection: yearCorr.corrected || monthCorr.corrected || dayCorr.corrected,
      };
    }
  }

  // Pattern B: Day Month Year (e.g. 17-01-2019, 17/01/2019, 17.01.2019, 17 01 2019)
  const patBMatch = cleanText.match(/^([0-9OoilL]{1,2})[-./\s]+([0-9OoilL]{1,2})[-./\s]+([0-9OoilL]{4})$/i);
  if (patBMatch) {
    const dayCorr = correctNumericString(patBMatch[1]);
    const monthCorr = correctNumericString(patBMatch[2]);
    const yearCorr = correctNumericString(patBMatch[3]);

    const d = parseInt(dayCorr.value, 10);
    const m = parseInt(monthCorr.value, 10);
    const y = parseInt(yearCorr.value, 10);

    if (isValidRealDate(y, m, d)) {
      return {
        formatted: `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
        usedCorrection: dayCorr.corrected || monthCorr.corrected || yearCorr.corrected,
      };
    }
  }

  return null;
}

/**
 * Validates if the numbers form a real calendar date.
 */
export function isValidRealDate(year: number, month: number, day: number): boolean {
  if (year < 1900 || year > 2100) return false;
  if (month < 1 || month > 12) return false;

  const daysInMonth = new Date(year, month, 0).getDate();
  if (day < 1 || day > daysInMonth) return false;

  return true;
}

/**
 * Validates if a date is in the future relative to the local current date (2026-07-13).
 */
export function isFutureDate(year: number, month: number, day: number): boolean {
  const localToday = new Date("2026-07-13T12:00:00");
  const dateObj = new Date(year, month - 1, day);
  return dateObj > localToday;
}

interface IssueDateCandidate {
  formattedDate: string;
  rawMatchedText: string;
  lineIndex: number;
  charIndex: number;
  usedCorrection: boolean;
  score: number;
  warnings: string[];
  conflict?: boolean;
  isHybrid?: boolean;
}

interface ParseHybridResult {
  formatted: string;
  usedCorrection: boolean;
  warnings: string[];
  conflict: boolean;
  confidencePenalty: number;
}

/**
 * Parser for Chinese-English hybrid month matches (e.g., 1月/JAN).
 */
export function parseHybridMatch(
  dayStr: string,
  monthPart: string,
  englishMonthStr: string,
  yearStr: string
): ParseHybridResult | null {
  const dayCorr = correctNumericString(dayStr);
  const yearCorr = correctNumericString(yearStr);
  const d = parseInt(dayCorr.value, 10);
  const y = parseInt(yearCorr.value, 10);

  let usedCorrection = dayCorr.corrected || yearCorr.corrected;
  let confidencePenalty = 0;
  const warnings: string[] = [];

  const englishMonth = MONTH_MAP[englishMonthStr.toLowerCase()];
  if (!englishMonth) return null;

  const monthPartCorr = correctNumericString(monthPart);
  if (monthPartCorr.corrected) {
    usedCorrection = true;
    confidencePenalty += 10;
  }

  const numericStr = monthPartCorr.value.replace(/[^0-9]/g, "");
  let numericMonth: number | null = null;
  if (numericStr) {
    const numVal = parseInt(numericStr, 10);
    if (numVal >= 1 && numVal <= 12) {
      numericMonth = numVal;
    }
  }

  let resolvedMonth = englishMonth;
  let conflict = false;

  if (numericMonth !== null) {
    if (numericMonth === englishMonth) {
      // Case A: agree
    } else {
      // Case D: conflict
      conflict = true;
      warnings.push("숫자 월과 영문 월 정보가 일치하지 않습니다.");
      confidencePenalty += 50;
    }
  } else {
    // Case B: English only reliable
    if (monthPart.toLowerCase() !== englishMonthStr.toLowerCase()) {
      confidencePenalty += 20;
    }
  }

  if (isValidRealDate(y, resolvedMonth, d)) {
    return {
      formatted: `${y}-${String(resolvedMonth).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
      usedCorrection,
      warnings,
      conflict,
      confidencePenalty
    };
  }

  return null;
}

/**
 * Main function to extract Passport Issue Date from general visible-zone OCR text.
 */
export function extractPassportIssueDate(
  ocrText: string,
  expirationDateStr?: string,
  extraOcrTexts?: { text: string; source: "primary" | "recovery" }[]
): {
  value: string;
  confidence: "high" | "medium" | "low";
  warnings: string[];
  multipleCandidatesFound?: boolean;
} {
  if (!ocrText) {
    return { value: "", confidence: "low", warnings: ["OCR 텍스트가 비어 있습니다."] };
  }

  interface LabelOccurrence {
    type: "issue" | "expiry" | "birth";
    text: string;
    lineIndex: number;
    charIndex: number;
  }

  const sources: { text: string; name: "primary" | "recovery" }[] = [
    { text: ocrText, name: "primary" }
  ];
  if (extraOcrTexts) {
    extraOcrTexts.forEach(item => {
      sources.push({ text: item.text, name: item.source });
    });
  }

  const allCandidates: (IssueDateCandidate & { source: "primary" | "recovery" })[] = [];
  let totalIssueLabelsFoundAcrossAllSources = 0;
  const labelsBySource: Record<string, LabelOccurrence[]> = {};

  sources.forEach(src => {
    const lines = src.text.split(/\r?\n/);
    const labels: LabelOccurrence[] = [];
    lines.forEach((line, lineIdx) => {
      const cleanedLine = cleanLabelText(line);
      // Find Issue labels
      ISSUE_LABELS.forEach(label => {
        let startIdx = cleanedLine.indexOf(label);
        while (startIdx !== -1) {
          labels.push({
            type: "issue",
            text: label,
            lineIndex: lineIdx,
            charIndex: startIdx,
          });
          startIdx = cleanedLine.indexOf(label, startIdx + 1);
        }
      });
      // Find Expiry labels
      EXPIRY_LABELS.forEach(label => {
        let startIdx = cleanedLine.indexOf(label);
        while (startIdx !== -1) {
          labels.push({
            type: "expiry",
            text: label,
            lineIndex: lineIdx,
            charIndex: startIdx,
          });
          startIdx = cleanedLine.indexOf(label, startIdx + 1);
        }
      });
      // Find Birth labels
      BIRTH_LABELS.forEach(label => {
        let startIdx = cleanedLine.indexOf(label);
        while (startIdx !== -1) {
          labels.push({
            type: "birth",
            text: label,
            lineIndex: lineIdx,
            charIndex: startIdx,
          });
          startIdx = cleanedLine.indexOf(label, startIdx + 1);
        }
      });
    });
    labelsBySource[src.name] = labels;
    if (labels.some(lbl => lbl.type === "issue")) {
      totalIssueLabelsFoundAcrossAllSources++;
    }
  });

  sources.forEach(src => {
    const lines = src.text.split(/\r?\n/);
    const labels = labelsBySource[src.name] || [];

    // 2. Regex matchers
    const regexC_generalized = /\b([0-9OoilL]{1,2})[\s/|\\.-]+(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|SEPT|OCT|NOV|DEC)\.?[\s/|\\.-]+([0-9OoilL]{4})\b/gi;
    const regexHybrid = /\b([0-9OoilL]{1,2})[\s/|\\.-]+([0-9OoilL]{1,2}[A-Za-z]?)\s*[월月]?[\s/|\\.-]*(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|SEPT|OCT|NOV|DEC)\.?[\s/|\\.-]+([0-9OoilL]{4})\b/gi;
    const regexA = /([0-9OoilL]{4})[-./년年\s]+([0-9OoilL]{1,2})[-./월月\s]+([0-9OoilL]{1,2})(?:일日)?/gi;
    const regexB = /\b([0-9OoilL]{1,2})[-./\s]+([0-9OoilL]{1,2})[-./\s]+([0-9OoilL]{4})\b/gi;

    const srcCandidates: IssueDateCandidate[] = [];

    const matchAndAddHybrid = (line: string, lineIdx: number) => {
      let match;
      regexHybrid.lastIndex = 0;
      while ((match = regexHybrid.exec(line)) !== null) {
        const matchedStr = match[0];
        const parsed = parseHybridMatch(match[1], match[2], match[3], match[4]);
        if (parsed) {
          srcCandidates.push({
            formattedDate: parsed.formatted,
            rawMatchedText: matchedStr,
            lineIndex: lineIdx,
            charIndex: match.index,
            usedCorrection: parsed.usedCorrection,
            score: 0,
            warnings: parsed.warnings,
            conflict: parsed.conflict,
            isHybrid: true,
          });
        }
      }
    };

    const matchAndAddStandard = (line: string, lineIdx: number, regex: RegExp) => {
      let match;
      regex.lastIndex = 0;
      while ((match = regex.exec(line)) !== null) {
        const matchedStr = match[0];
        const parsed = parseDateString(matchedStr);
        if (parsed) {
          srcCandidates.push({
            formattedDate: parsed.formatted,
            rawMatchedText: matchedStr,
            lineIndex: lineIdx,
            charIndex: match.index,
            usedCorrection: parsed.usedCorrection,
            score: 0,
            warnings: [],
          });
        }
      }
    };

    lines.forEach((line, lineIdx) => {
      matchAndAddHybrid(line, lineIdx);
      matchAndAddStandard(line, lineIdx, regexC_generalized);
      matchAndAddStandard(line, lineIdx, regexA);
      matchAndAddStandard(line, lineIdx, regexB);
    });

    // Deduplicate within this source
    const uniqueSrcCandidates: IssueDateCandidate[] = [];
    const seenPositions = new Set<string>();
    srcCandidates.forEach(cand => {
      const posKey = `${cand.lineIndex}-${cand.charIndex}`;
      if (!seenPositions.has(posKey)) {
        seenPositions.add(posKey);
        uniqueSrcCandidates.push(cand);
      }
    });

    // Score candidates against the labels in the same source
    uniqueSrcCandidates.forEach(cand => {
      const candParts = cand.formattedDate.split("-").map(p => parseInt(p, 10));
      const [y, m, d] = candParts;

      if (isFutureDate(y, m, d)) {
        cand.score = -1000;
        cand.warnings.push("발급일이 미래 날짜일 수 없습니다.");
        return;
      }

      if (expirationDateStr) {
        const expParts = expirationDateStr.split("-").map(p => parseInt(p, 10));
        if (expParts.length === 3) {
          const expDate = new Date(expParts[0], expParts[1] - 1, expParts[2]);
          const issDate = new Date(y, m - 1, d);
          if (issDate >= expDate) {
            cand.score = -1000;
            cand.warnings.push("발급일이 만료일보다 늦거나 같을 수 없습니다.");
            return;
          }
        }
      }

      let minIssueDist = Infinity;
      let closestIssue: LabelOccurrence | null = null;
      let minExpiryDist = Infinity;
      let closestExpiry: LabelOccurrence | null = null;
      let minBirthDist = Infinity;
      let closestBirth: LabelOccurrence | null = null;

      labels.forEach(lbl => {
        const lineDiff = cand.lineIndex - lbl.lineIndex;
        let dist = Infinity;
        if (lineDiff === 0 && cand.charIndex >= lbl.charIndex) {
          dist = cand.charIndex - lbl.charIndex;
        } else if (lineDiff > 0 && lineDiff <= 3) {
          dist = lineDiff * 100 + cand.charIndex;
        }

        if (dist !== Infinity) {
          if (lbl.type === "issue") {
            if (dist < minIssueDist) {
              minIssueDist = dist;
              closestIssue = lbl;
            }
          } else if (lbl.type === "expiry") {
            if (dist < minExpiryDist) {
              minExpiryDist = dist;
              closestExpiry = lbl;
            }
          } else if (lbl.type === "birth") {
            if (dist < minBirthDist) {
              minBirthDist = dist;
              closestBirth = lbl;
            }
          }
        }
      });

      // If no issue label in the same source, but other sources have one, we can "transfer" its position!
      if (!closestIssue && totalIssueLabelsFoundAcrossAllSources > 0) {
        for (const otherSrcName of Object.keys(labelsBySource)) {
          if (otherSrcName === src.name) continue;
          const otherLabels = labelsBySource[otherSrcName] || [];
          const otherIssueLabels = otherLabels.filter(lbl => lbl.type === "issue");
          if (otherIssueLabels.length > 0) {
            closestIssue = otherIssueLabels[0];
            minIssueDist = 150; // virtual distance
            break;
          }
        }
      }

      if (minExpiryDist !== Infinity && minExpiryDist <= minIssueDist) {
        cand.score -= 200;
      }
      if (minBirthDist !== Infinity && minBirthDist <= minIssueDist) {
        cand.score -= 200;
      }

      if (!closestIssue) {
        if (totalIssueLabelsFoundAcrossAllSources > 0) {
          cand.score -= 100;
        } else {
          if (src.name === "recovery") {
            cand.score += 50;
            if (!cand.usedCorrection) cand.score += 30;
            if (expirationDateStr) cand.score += 30;
          } else {
            cand.score -= 200;
          }
        }
        cand.warnings.push("발급일 항목과 날짜의 위치 관계가 불확실합니다.");
      } else {
        cand.score += 100;

        const lineDiff = cand.lineIndex - closestIssue.lineIndex;
        const isTransferred = !labels.includes(closestIssue);
        if (isTransferred) {
          cand.score += 40; // mild proximity bonus for transferred label
        } else {
          if (lineDiff === 0) {
            cand.score += 120;
          } else if (lineDiff === 1) {
            cand.score += 60;
          } else if (lineDiff === 2) {
            cand.score += 20;
          }
        }

        if (!cand.usedCorrection) {
          cand.score += 50;
        }

        if (expirationDateStr) {
          cand.score += 50;
        }

        if (closestExpiry && closestExpiry.lineIndex === cand.lineIndex) {
          const expDist = cand.charIndex - closestExpiry.charIndex;
          const issDist = cand.charIndex - closestIssue.charIndex;
          if (expDist >= 0 && expDist < issDist) {
            cand.score -= 300;
          }
        }
      }

      if (cand.isHybrid) {
        if (cand.conflict) {
          cand.score -= 150;
        } else {
          cand.score += 60;
        }
      }

      if (src.name === "recovery") {
        cand.score -= 5;
      }

      if (cand.score > 0) {
        allCandidates.push({
          ...cand,
          source: src.name
        });
      }
    });
  });

  // If there's a strong primary candidate (score >= 200, !usedCorrection), heavily penalize recovery candidates
  const hasStrongPrimary = allCandidates.some(cand => cand.source === "primary" && cand.score >= 200 && !cand.usedCorrection);
  if (hasStrongPrimary) {
    allCandidates.forEach(cand => {
      if (cand.source === "recovery") {
        cand.score -= 150;
      }
    });
  }

  if (allCandidates.length === 0) {
    return {
      value: "",
      confidence: "low",
      warnings: ["신뢰할 수 있는 발급일 후보를 찾지 못했습니다."],
    };
  }

  allCandidates.sort((a, b) => b.score - a.score);

  const best = allCandidates[0];
  const otherCandidates = allCandidates.slice(1);
  const multipleCandidates = otherCandidates.length > 0;
  const scoreDiffWithSecond = multipleCandidates ? (best.score - otherCandidates[0].score) : Infinity;

  const warningsSet = new Set<string>();

  best.warnings?.forEach(w => warningsSet.add(w));

  if (best.source === "recovery") {
    warningsSet.add("저해상도 이미지 보정 인식을 사용했습니다.");
  }

  if (best.isHybrid) {
    if (best.conflict) {
      warningsSet.add("숫자 월과 영문 월 정보가 일치하지 않습니다.");
    } else {
      warningsSet.add("중국어·영어 혼합 날짜 형식을 정규화했습니다.");
    }
  }

  if (best.usedCorrection) {
    warningsSet.add("날짜 문자 일부를 문맥에 따라 보정했습니다.");
  }

  if (multipleCandidates && scoreDiffWithSecond < 50) {
    warningsSet.add("발급일 후보가 여러 개 발견되었습니다.");
  }

  if (totalIssueLabelsFoundAcrossAllSources === 0) {
    warningsSet.add("발급일 항목과 날짜의 위치 관계가 불확실합니다.");
  }

  let confidence: "high" | "medium" | "low" = "medium";

  if (best.source === "recovery") {
    confidence = "medium";
    if (best.conflict || best.score < 100) {
      confidence = "low";
    }
  } else {
    if (best.score >= 250 && !best.usedCorrection && scoreDiffWithSecond >= 50 && !best.conflict) {
      confidence = "high";
    } else if (best.score >= 120 && !best.conflict) {
      confidence = "medium";
    } else {
      confidence = "low";
    }
  }

  if (totalIssueLabelsFoundAcrossAllSources === 0) {
    confidence = "low";
  }

  if (best.usedCorrection) {
    confidence = "low";
  }

  if (multipleCandidates && scoreDiffWithSecond < 50) {
    confidence = "low";
  }

  return {
    value: best.formattedDate,
    confidence,
    warnings: Array.from(warningsSet),
    multipleCandidatesFound: multipleCandidates,
  };
}

export function extractGlobalEnglishIssueDate(
  text: string,
  birthDate?: string,
  expiryDate?: string
): { value: string; confidence: "high" | "medium" | "low" } {
  if (!text) return { value: "", confidence: "low" };

  const lines = text.split("\n").map(l => l.trim());
  const labels = ["date of issue", "issue date", "date issued", "issued on"];

  const labelLineIndices: number[] = [];
  lines.forEach((line, idx) => {
    const norm = line.toLowerCase().replace(/[^a-z\s]/g, " ").replace(/\s+/g, " ").trim();
    for (const lbl of labels) {
      if (norm.includes(lbl)) {
        labelLineIndices.push(idx);
        break;
      }
    }
  });

  const r1 = /(?:^|[^\dOoIilL])([0-9OoIilL]{1,2})\s+(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|SEPT|OCT|NOV|DEC)\s+([0-9OoIilL]{4})(?=[^\dOoIilL]|$)/gi;
  const r2 = /(?:^|[^\dOoIilL])([0-9OoIilL]{1,2})\/([0-9OoIilL]{1,2})\/([0-9OoIilL]{4})(?=[^\dOoIilL]|$)/gi;
  const r3 = /(?:^|[^\dOoIilL])([0-9OoIilL]{4})-([0-9OoIilL]{1,2})-([0-9OoIilL]{1,2})(?=[^\dOoIilL]|$)/gi;

  function correct(s: string) {
    return s.replace(/[Oo]/g, "0").replace(/[IiLl]/g, "1");
  }

  const MONTHS: Record<string, number> = {
    jan:1,feb:2,mar:3,apr:4,may:5,jun:6,jul:7,aug:8,sep:9,sept:9,oct:10,nov:11,dec:12
  };

  const candidates = new Map<string, number[]>();

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    const addCand = (y: number, m: number, d: number) => {
      if (isValidRealDate(y, m, d)) {
        const yStr = String(y).padStart(4, "0");
        const mStr = String(m).padStart(2, "0");
        const dStr = String(d).padStart(2, "0");
        const formatted = `${yStr}-${mStr}-${dStr}`;
        if (!candidates.has(formatted)) {
          candidates.set(formatted, []);
        }
        candidates.get(formatted)!.push(i);
      }
    };

    for (const match of Array.from(line.matchAll(r1))) {
      addCand(
        parseInt(correct(match[3]), 10),
        MONTHS[match[2].toLowerCase()]!,
        parseInt(correct(match[1]), 10)
      );
    }
    for (const match of Array.from(line.matchAll(r2))) {
      addCand(
        parseInt(correct(match[3]), 10),
        parseInt(correct(match[2]), 10),
        parseInt(correct(match[1]), 10)
      );
    }
    for (const match of Array.from(line.matchAll(r3))) {
      addCand(
        parseInt(correct(match[1]), 10),
        parseInt(correct(match[2]), 10),
        parseInt(correct(match[3]), 10)
      );
    }
  }

  const validCandidates: string[] = [];

  for (const [dateStr, lineIndices] of candidates.entries()) {
    if (birthDate && dateStr <= birthDate) continue;
    if (expiryDate && dateStr >= expiryDate) continue;

    let adjacent = false;
    for (const dLine of lineIndices) {
      for (const lLine of labelLineIndices) {
        if (Math.abs(dLine - lLine) <= 1) {
          adjacent = true;
          break;
        }
      }
      if (adjacent) break;
    }

    if (adjacent) {
      validCandidates.push(dateStr);
    }
  }

  if (validCandidates.length === 1) {
    return { value: validCandidates[0], confidence: "high" };
  }

  return { value: "", confidence: "low" };
}
