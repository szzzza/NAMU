import { parseTd3Mrz } from "./src/utils/mrzParser";
import { extractGlobalEnglishIssueDate, parseDateString, isFutureDate } from "./src/utils/passportIssueDateExtractor";
import * as fs from 'fs';

// Mock test using exact conditions from passportOcrService
function simulateRouting(visualZoneText: string, mrzRaw: string) {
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
      
      const isChn = parsed.nationality === "CHN" || parsed.mrzRaw.includes("CHN");
      
      if (!isChn) {
        // Generic bounded issue-date fallback
        const regexC = /\b([0-9OoilL]{1,2})[\s/|\\.-]+(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|SEPT|OCT|NOV|DEC)\.?[\s/|\\.-]+([0-9OoilL]{4})\b/gi;
        const regexA = /\b([0-9OoilL]{4})[-./년年\s]+([0-9OoilL]{1,2})[-./월月\s]+([0-9OoilL]{1,2})(?:일日)?\b/gi;
        const regexB = /\b([0-9OoilL]{1,2})[-./\s]+([0-9OoilL]{1,2})[-./\s]+([0-9OoilL]{4})\b/gi;

        const rawCands: string[] = [];
        let m;
        while ((m = regexC.exec(visualZoneText)) !== null) rawCands.push(m[0]);
        while ((m = regexA.exec(visualZoneText)) !== null) rawCands.push(m[0]);
        while ((m = regexB.exec(visualZoneText)) !== null) rawCands.push(m[0]);

        const validCands = new Set<string>();
        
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
                if (candDateObj <= bDate) skip = true;
              }
              if (parsed.passportExpiryDate) {
                const eParts = parsed.passportExpiryDate.split("-").map(Number);
                const eDate = new Date(eParts[0], eParts[1] - 1, eParts[2]);
                if (candDateObj >= eDate) skip = true;
              }
              
              if (!skip) {
                validCands.add(parsedDate.formatted);
              }
            }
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
      } else {
        diagnostics.genericFallbackExecuted = false;
      }
    }

    const needsChnRecovery = 
      (!issueDateResult.value || issueDateResult.confidence === "low") &&
      (parsed.nationality === "CHN" || parsed.mrzRaw.includes("CHN"));
      
    diagnostics.recoveryRequested = needsChnRecovery;
    diagnostics.recoveryExecuted = needsChnRecovery; // Simulated

    if (needsChnRecovery) {
      // Simulate successful CHN recovery
      issueDateResult.value = "2019-01-18";
      issueDateResult.confidence = "medium";
      issueDateResult.warnings = ["중국 여권 발급일 영역에서 날짜를 복구했습니다."];
      diagnostics.finalSource = "label_date_std";
    }

    return { issueDateResult, diagnostics };
}

const chnMrz = "P<CHNWANG<<PING<<<<<<<<<<<<<<<<<<<<<<<<<<<<<\nEA00000008CHN8808088M2901170<<<<<<<<<<<<<<00";
const chnVisual = "S571 Date of dinth\nESE 20 MAR 1985\nBHU Dae of ase\n18 1//JAN 2019\nHEMT Dare of ergy";
const chnRes = simulateRouting(chnVisual, chnMrz);

const nepalMrz = "P<NPLSHAHI<<MANOJ<<<<<<<<<<<<<<<<<<<<<<<<<<<\n09037149<5NPL7806201<25072934546130<<<<<<<50";
const nepalVisual = "birth date: 20 JUN 1978\nunlabeled candidate: 30 JUL 2015\nMRZ expiry: 2025-07-29";
const nepalRes = simulateRouting(nepalVisual, nepalMrz);

const successfulPrimaryVisual = "date of issue: 18 JAN 2019";
const successfulPrimaryRes = simulateRouting(successfulPrimaryVisual, chnMrz);

console.log("=== CHN EXPECTED RESULT ===");
console.log(JSON.stringify(chnRes, null, 2));

console.log("\n=== NEPAL EXPECTED RESULT ===");
console.log(JSON.stringify(nepalRes, null, 2));

console.log("\n=== SUCCESSFUL PRIMARY ===");
console.log(JSON.stringify(successfulPrimaryRes, null, 2));
