/**
 * MRZ Parser for TD3 Passport Format
 * Implements standard check digit validations and auto-corrections for OCR errors.
 */

export interface ParsedMrz {
  surname: string;
  givenNames: string;
  fullName: string;
  passportNumber: string;
  nationality: string;
  birthDate: string; // YYYY-MM-DD
  sex: string; // Male / Female / Other
  passportExpiryDate: string; // YYYY-MM-DD
  mrzRaw: string;
  isValid: boolean;
  validationErrors: string[];
  fieldValidation: Record<string, boolean>;
  fieldConfidence?: Record<string, "high" | "medium" | "low">;
}

/**
 * Weighted modulo 10 check digit algorithm for MRZ (weights 7, 3, 1)
 */
export function calculateCheckDigit(str: string): number {
  const weights = [7, 3, 1];
  let sum = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str[i];
    let val = 0;
    if (char >= "0" && char <= "9") {
      val = parseInt(char, 10);
    } else if (char >= "A" && char <= "Z") {
      val = char.charCodeAt(0) - 65 + 10;
    } else if (char === "<") {
      val = 0;
    }
    sum += val * weights[i % 3];
  }
  return sum % 10;
}

/**
 * Substitutes common OCR errors for numeric fields (e.g. passport number, dates)
 */
export function correctToNumeric(str: string): string {
  const map: { [key: string]: string } = {
    O: "0",
    o: "0",
    I: "1",
    i: "1",
    l: "1",
    Z: "2",
    z: "2",
    S: "5",
    s: "5",
    B: "8",
    b: "8",
    G: "6",
    g: "6",
  };
  return str
    .split("")
    .map((char) => map[char] || char)
    .join("");
}

/**
 * Substitutes common OCR errors for alphabetic fields (e.g. nationality, name)
 */
export function correctToAlphabetic(str: string): string {
  const map: { [key: string]: string } = {
    "0": "O",
    "1": "I",
    "2": "Z",
    "5": "S",
    "8": "B",
    "6": "G",
  };
  return str
    .split("")
    .map((char) => map[char] || char)
    .join("");
}

/**
 * Formats standard YYMMDD to YYYY-MM-DD
 */
export function formatMrzDate(yyMmDd: string, isExpiry: boolean = false): string {
  if (yyMmDd.length !== 6) return yyMmDd;
  const yy = parseInt(yyMmDd.slice(0, 2), 10);
  const mm = yyMmDd.slice(2, 4);
  const dd = yyMmDd.slice(4, 6);
  
  const currentYear = new Date().getFullYear();
  const currentYY = currentYear % 100;
  
  let century = 1900;
  if (isExpiry) {
    // Expiry date is usually in the future
    century = yy < currentYY - 20 ? 2100 : 2000;
  } else {
    // Birthdate is usually in the past
    century = yy <= currentYY ? 2000 : 1900;
  }
  
  const yyyy = century + yy;
  return `${yyyy}-${mm}-${dd}`;
}


export function repairNameField(rawNameBlock: string): { surname: string; givenNames: string; fullName: string; confidence: "high" | "medium" | "low" } {
  let confidence: "high" | "medium" | "low" = "high";
  let str = rawNameBlock.replace(/[^A-Z0-9<]/g, "");

  const trailingRegex = /<{2,}[<CILK10O|]*$/;
  const match = str.match(trailingRegex);
  if (match) {
    if (/[^<]/.test(match[0])) confidence = "medium";
    str = str.slice(0, str.length - match[0].length);
  }
  
  if (!str.includes("<<")) {
    const candidateRegex = /[KLI10|]*<[KLI10|]*|<[KLI10|]+|[KLI10|]+</g;
    const matches = [];
    const regex2 = /([<KLI10|]{2,})/g;
    let m;
    while ((m = regex2.exec(str)) !== null) {
      if (m[0].includes("<")) {
        matches.push(m);
      }
    }
    
    if (matches.length > 0) {
      const best = matches[0];
      str = str.slice(0, best.index) + "<<" + str.slice(best.index + best[0].length);
      confidence = "medium";
    } else {
      const noBrackets = str.match(/([KLI10|]{2,})/g);
      if (!str.includes("<") && noBrackets && noBrackets.length > 0) {
        const best = noBrackets[0];
        str = str.replace(best, "<<");
        confidence = "medium";
      }
    }
  }
  
  let surname = "";
  let givenNames = "";
  if (str.includes("<<")) {
    const parts = str.split("<<");
    surname = parts[0];
    givenNames = parts.slice(1).join("<");
  } else if (str.includes("<")) {
    const parts = str.split("<");
    surname = parts[0];
    givenNames = parts.slice(1).join("<");
  } else {
    surname = str;
  }
  
  const cleanToken = (token: string) => {
    let repaired = false;
    const res = token.replace(/<+/g, (m) => {
      if (m !== "<") repaired = true;
      return " ";
    }).trim().replace(/\s+/g, " ");
    return { res, repaired };
  };

  const sur = cleanToken(surname);
  const giv = cleanToken(givenNames);
  if (sur.repaired || giv.repaired) confidence = "medium";
  surname = sur.res;
  givenNames = giv.res;

  if (!surname) confidence = "low";

  return {
    surname,
    givenNames,
    fullName: `${surname} ${givenNames}`.trim(),
    confidence
  };
}

/**
 * Clean and parse name block SURNAME<<GIVEN<NAMES
 */
export function parseMrzName(nameStr: string): { surname: string; givenNames: string; fullName: string } {
  const parts = nameStr.split("<<");
  const surname = (parts[0] || "").replace(/</g, " ").trim();
  const givenNames = (parts[1] || "").replace(/</g, " ").trim();
  const fullName = `${givenNames} ${surname}`.trim();
  return { surname, givenNames, fullName };
}

/**
 * Attempt to find and parse standard two-line TD3 MRZ from raw text
 */
export function parseTd3Mrz(text: string): ParsedMrz | null {
  // Clean text and look for 2 lines of 44 uppercase/numeric chars (including <)
  const lines = text
    .split("\n")
    .map((l) => l.toUpperCase().replace(/[^A-Z0-9<]/g, "").trim())
    .filter((l) => l.length >= 40 && l.length <= 50); // allow slightly dirty length
    
  // Find a pair of sequential lines of length ~44 where first line starts with 'P' (or standard passport indicators)
  let mrzLine1 = "";
  let mrzLine2 = "";
  
  for (let i = 0; i < lines.length - 1; i++) {
    const l1 = lines[i];
    const l2 = lines[i + 1];
    if (l1.length >= 44 && l2.length >= 44 && (l1.startsWith("P") || l1.includes("<P") || l1.slice(1, 4).includes("P"))) {
      // Clean to exactly 44 chars
      mrzLine1 = l1.substring(l1.indexOf("P"), l1.indexOf("P") + 44);
      mrzLine2 = l2.substring(0, 44);
      break;
    }
  }
  
  if (!mrzLine1 || !mrzLine2 || mrzLine1.length !== 44 || mrzLine2.length !== 44) {
    // If no sequential lines found, let's try a relaxed search in any line containing 'P<' followed by a line
    const pLines = lines.filter(l => l.startsWith("P") && l.length >= 44);
    if (pLines.length > 0) {
      mrzLine1 = pLines[0].slice(0, 44);
      // Find another line with numbers (which is line 2)
      const otherLines = lines.filter(l => l !== pLines[0] && l.length >= 44 && /[0-9]/.test(l));
      if (otherLines.length > 0) {
        mrzLine2 = otherLines[0].slice(0, 44);
      }
    }
  }
  

  if (!mrzLine1 || !mrzLine2 || mrzLine1.length !== 44 || mrzLine2.length !== 44) {
    return null;
  }

  if (mrzLine1[0] === "P") {
    const c = mrzLine1[1];
    if (c === "0" || !/^[A-Z<]$/.test(c)) {
      mrzLine1 = "P<" + mrzLine1.slice(2);
    }
  }

  const mrzRaw = `${mrzLine1}\n${mrzLine2}`;

  const validationErrors: string[] = [];

  
  // Line 1 Fields: P<KORNAME<<GIVEN<<<<...
  const issuingState = correctToAlphabetic(mrzLine1.slice(2, 5));
  const rawNameBlock = mrzLine1.slice(5, 44);
  const { surname, givenNames, fullName, confidence: nameConfidence } = repairNameField(rawNameBlock);

  const fieldValidation: Record<string, boolean> = {
    passportNumber: true,
    birthDate: true,
    passportExpiryDate: true,
    composite: true,
    name: nameConfidence === "high",
    nationality: /^[A-Z]{3}$/.test(mrzLine2.slice(10, 13)),
  };
  
  // Line 2 Fields: Passport Number (0..8), Check Digit (9), Nationality (10..12), BirthDate (13..18), Check Digit (19), Sex (20), ExpiryDate (21..26), Check Digit (27), Optional (28..41), Check Digit (42), Composite (43)
  let passportNoRaw = mrzLine2.slice(0, 9);
  let passportNoCheck = mrzLine2[9];
  let nationality = correctToAlphabetic(mrzLine2.slice(10, 13));
  let birthDateRaw = mrzLine2.slice(13, 19);
  let birthDateCheck = mrzLine2[19];
  const sexChar = mrzLine2[20];
  let expiryDateRaw = mrzLine2.slice(21, 27);
  let expiryDateCheck = mrzLine2[27];
  let personalNoRaw = mrzLine2.slice(28, 42);
  let personalNoCheck = mrzLine2[42];
  const compositeCheck = mrzLine2[43];
  
  // Validation and Corrections
  // 1. Passport Number check digit
  let calculatedCheck = calculateCheckDigit(passportNoRaw);
  let parsedCheck = parseInt(passportNoCheck, 10);
  if (calculatedCheck !== parsedCheck) {
    // Try auto-correcting passport number to numeric
    const correctedNo = correctToNumeric(passportNoRaw);
    if (calculateCheckDigit(correctedNo) === parsedCheck) {
      passportNoRaw = correctedNo;
    } else {
      // Also check if the check digit itself was mistranscribed
      const correctedCheckDigit = correctToNumeric(passportNoCheck);
      const parsedCorrectedCheck = parseInt(correctedCheckDigit, 10);
      if (calculateCheckDigit(passportNoRaw) === parsedCorrectedCheck) {
        passportNoCheck = correctedCheckDigit;
      } else {
        validationErrors.push("여권번호 체크숫자 검증 실패");
        fieldValidation.passportNumber = false;
      }
    }
  }
  
  // 2. Birth Date check digit
  const numericBirth = correctToNumeric(birthDateRaw);
  if (numericBirth !== birthDateRaw) {
    birthDateRaw = numericBirth;
  }
  calculatedCheck = calculateCheckDigit(birthDateRaw);
  parsedCheck = parseInt(correctToNumeric(birthDateCheck), 10);
  if (calculatedCheck !== parsedCheck) {
    validationErrors.push("생년월일 체크숫자 검증 실패");
    fieldValidation.birthDate = false;
  }
  
  // 3. Expiry Date check digit
  const numericExpiry = correctToNumeric(expiryDateRaw);
  if (numericExpiry !== expiryDateRaw) {
    expiryDateRaw = numericExpiry;
  }
  calculatedCheck = calculateCheckDigit(expiryDateRaw);
  parsedCheck = parseInt(correctToNumeric(expiryDateCheck), 10);
  if (calculatedCheck !== parsedCheck) {
    validationErrors.push("여권만료일 체크숫자 검증 실패");
    fieldValidation.passportExpiryDate = false;
  }
  
  // 4. Personal optional number check digit (if present)
  if (personalNoRaw.replace(/</g, "") !== "") {
    calculatedCheck = calculateCheckDigit(personalNoRaw);
    parsedCheck = parseInt(correctToNumeric(personalNoCheck), 10);
    if (isNaN(parsedCheck) && personalNoCheck === "<") {
      // sometimes optional fields don't have check digits and have '<'
    } else if (calculatedCheck !== parsedCheck) {
      // Optional field errors are warnings rather than failure, but we can register it
    }
  }
  
  // 5. Composite check digit verification
  const compositePart = passportNoRaw + passportNoCheck + birthDateRaw + birthDateCheck + expiryDateRaw + expiryDateCheck + personalNoRaw + personalNoCheck;
  calculatedCheck = calculateCheckDigit(compositePart);
  parsedCheck = parseInt(correctToNumeric(compositeCheck), 10);
  if (calculatedCheck !== parsedCheck) {
    validationErrors.push("전체(Composite) 체크숫자 검증 실패");
    fieldValidation.composite = false;
  }
  
  const sex = sexChar === "M" ? "male" : sexChar === "F" ? "female" : "other";
  
  return {
    surname,
    givenNames,
    fullName,
    passportNumber: passportNoRaw.replace(/</g, ""),
    nationality: nationality.replace(/</g, ""),
    birthDate: formatMrzDate(birthDateRaw, false),
    sex,
    passportExpiryDate: formatMrzDate(expiryDateRaw, true),
    mrzRaw,
    isValid: validationErrors.length === 0,
    validationErrors,
    fieldValidation,
    fieldConfidence: {
      name: nameConfidence,
      nationality: /^[A-Z]{3}$/.test(nationality) ? "high" : "low",
    }
  };
}
