import { parseTd3Mrz } from "./src/utils/mrzParser";
import { extractGlobalEnglishIssueDate, parseDateString, isFutureDate } from "./src/utils/passportIssueDateExtractor";
import * as fs from 'fs';

// Mock test using exact conditions from passportOcrService
function simulateFallback(visualZoneText: string, mrzRaw: string) {
    const parsed = parseTd3Mrz(mrzRaw);
    if (!parsed) throw new Error("Parse failed");

    let globalRes = extractGlobalEnglishIssueDate(visualZoneText, parsed.birthDate, parsed.passportExpiryDate);
    
    let issueDateResult = { value: "", confidence: "low", warnings: [] as string[] };
    let diagnostics: any = { primaryAttempted: true };

    if (globalRes.value) {
      issueDateResult.value = globalRes.value;
      issueDateResult.confidence = globalRes.confidence as any;
      diagnostics.primarySucceeded = true;
      diagnostics.primaryValue = globalRes.value;
      diagnostics.primaryConfidence = globalRes.confidence;
    } else {
      diagnostics.primarySucceeded = false;
      diagnostics.primaryValue = null;
      diagnostics.primaryConfidence = null;
      
      const regexC = /\b([0-9OoilL]{1,2})[\s/|\\.-]+(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|SEPT|OCT|NOV|DEC)\.?[\s/|\\.-]+([0-9OoilL]{4})\b/gi;
      const regexA = /\b([0-9OoilL]{4})[-./년年\s]+([0-9OoilL]{1,2})[-./월月\s]+([0-9OoilL]{1,2})(?:일日)?\b/gi;
      const regexB = /\b([0-9OoilL]{1,2})[-./\s]+([0-9OoilL]{1,2})[-./\s]+([0-9OoilL]{4})\b/gi;

      const rawCands: string[] = [];
      let m;
      while ((m = regexC.exec(visualZoneText)) !== null) rawCands.push(m[0]);
      while ((m = regexA.exec(visualZoneText)) !== null) rawCands.push(m[0]);
      while ((m = regexB.exec(visualZoneText)) !== null) rawCands.push(m[0]);

      const validCands = new Set<string>();
      const detected = [...rawCands];
      const rejected: any[] = [];
      
      for (const candText of rawCands) {
        const parsedDate = parseDateString(candText);
        if (parsedDate) {
          const parts = parsedDate.formatted.split("-").map(Number);
          const [y, month, d] = parts;
          
          if (!isFutureDate(y, month, d)) {
            const candDateObj = new Date(y, month - 1, d);
            let skip = false;
            
            if (parsed.birthDate) {
              const bParts = parsed.birthDate.split("-").map(Number);
              const bDate = new Date(bParts[0], bParts[1] - 1, bParts[2]);
              if (candDateObj <= bDate) { skip = true; rejected.push({ cand: parsedDate.formatted, reason: 'birth' }); }
            }
            if (!skip && parsed.passportExpiryDate) {
              const eParts = parsed.passportExpiryDate.split("-").map(Number);
              const eDate = new Date(eParts[0], eParts[1] - 1, eParts[2]);
              if (candDateObj >= eDate) { skip = true; rejected.push({ cand: parsedDate.formatted, reason: 'expiry' }); }
            }
            
            if (!skip) {
              validCands.add(parsedDate.formatted);
            }
          } else {
            rejected.push({ cand: parsedDate.formatted, reason: 'future' });
          }
        } else {
            rejected.push({ cand: candText, reason: 'invalid' });
        }
      }

      if (validCands.size === 1) {
        issueDateResult.value = Array.from(validCands)[0];
        issueDateResult.confidence = "medium" as any;
        issueDateResult.warnings.push("여권 시각영역에서 발급일 후보를 복구했습니다.");
        diagnostics.genericFallbackExecuted = true;
        diagnostics.primaryValue = issueDateResult.value;
        diagnostics.primaryConfidence = issueDateResult.confidence;
      } else {
        diagnostics.genericFallbackExecuted = true;
      }
      
      diagnostics.detected = detected;
      diagnostics.rejected = rejected;
    }
    
    return { issueDateResult, diagnostics };
}

console.log("=== NEPAL EXPECTED RESULT ===");
const nepalMrz = "P<NPLSHAHI<<MANOJ<<<<<<<<<<<<<<<<<<<<<<<<<<<\n09037149<5NPL7806201<25072934546130<<<<<<<50";
const nepalVisual = "birth date: 20 JUN 1978\nunlabeled candidate: 30 JUL 2015\nMRZ expiry: 2025-07-29";
const nepalRes = simulateFallback(nepalVisual, nepalMrz);
console.log(JSON.stringify(nepalRes, null, 2));

console.log("\n=== CHN REGRESSION ===");
const chnMrz = "P<CHNWANG<<PING<<<<<<<<<<<<<<<<<<<<<<<<<<<<<\nEA00000008CHN8808088M2901170<<<<<<<<<<<<<<00";
const chnVisual = "签发日期 / Date of issue\n18 JAN 2019";
const chnRes = simulateFallback(chnVisual, chnMrz);
console.log(JSON.stringify(chnRes, null, 2));

console.log("\n=== MULTIPLE CANDIDATES RETURN EMPTY ===");
const multiVisual = "birth date: 20 JUN 1978\nunlabeled candidate: 30 JUL 2015\nanother date: 01 AUG 2016\nMRZ expiry: 2025-07-29";
const multiRes = simulateFallback(multiVisual, nepalMrz);
console.log(JSON.stringify(multiRes.issueDateResult, null, 2));

console.log("\n=== EXPIRED DATE IS REJECTED ===");
const expiryVisual = "birth date: 20 JUN 1978\nunlabeled candidate: 30 JUL 2026\nMRZ expiry: 2025-07-29";
const expiryRes = simulateFallback(expiryVisual, nepalMrz);
console.log(JSON.stringify(expiryRes.diagnostics.rejected, null, 2));

