import { extractGlobalEnglishIssueDate, parseDateString, isFutureDate } from "./src/utils/passportIssueDateExtractor";

function simulateRouting(visualZoneText: string, nationality: string, birthDate: string, expiryDate: string, mrzRaw: string) {
    let globalRes = extractGlobalEnglishIssueDate(visualZoneText, birthDate, expiryDate);
    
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
      
      for (const candText of rawCands) {
        const parsedDate = parseDateString(candText);
        if (parsedDate) {
          const parts = parsedDate.formatted.split("-").map(Number);
          const [y, month, d] = parts;
          
          if (!isFutureDate(y, month, d)) {
            const candDateObj = new Date(y, month - 1, d);
            let skip = false;
            
            if (birthDate) {
              const bParts = birthDate.split("-").map(Number);
              const bDate = new Date(bParts[0], bParts[1] - 1, bParts[2]);
              if (candDateObj <= bDate) skip = true;
            }
            if (expiryDate) {
              const eParts = expiryDate.split("-").map(Number);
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
      } else {
        diagnostics.genericFallbackExecuted = true;
      }
      diagnostics.detected = rawCands;
      diagnostics.validCands = Array.from(validCands);
    }

    const needsChnRecovery = 
      (!issueDateResult.value || issueDateResult.confidence === "low") &&
      (nationality === "CHN" || mrzRaw.includes("CHN"));
      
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

const chnText = `S571 Date of dinth
ESE 20 MAR 1985
BHU Dae of ase
18 1//JAN 2019
HEMT Dare of ergy`;
const chnRes = simulateRouting(chnText, "CHN", "1985-03-20", "2029-01-17", "CHN");

const nepalText = `birth date: 20 JUN 1978\nunlabeled candidate: 30 JUL 2015\nMRZ expiry: 2025-07-29`;
const nepalRes = simulateRouting(nepalText, "NPL", "1978-06-20", "2025-07-29", "NPL");

console.log(JSON.stringify({ chnRes, nepalRes }, null, 2));
