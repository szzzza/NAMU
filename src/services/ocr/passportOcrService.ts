
import { parseTd3Mrz } from "../../utils/mrzParser";
import { preprocessImage, createChnRecoveryCrops, cleanupChnRecoveryCrops, ChnRecoveryCropResult } from "./imagePreprocessing";
import { OcrSession, OcrProgressUpdate } from "./ocrWorkerService";
import { OcrStatus, PassportOcrData } from "../../types/ocr";
import { extractPassportIssueDate, extractGlobalEnglishIssueDate, parseDateString, parseHybridMatch, isFutureDate } from "../../utils/passportIssueDateExtractor";
import { BUILD_INFO } from "../../utils/buildInfo";

type CandidateMatch = {
  raw: string;
  startIndex: number;
  endIndex: number;
  type: string;
  value: string;
};

export function extractStrictChnRecoveryCandidate(text: string, birthDateStr?: string, expiryDateStr?: string): string | null {
  const matches: CandidateMatch[] = [];
  const lines = text.split(/\r?\n/);

  // We enforce word boundaries around the 4 characters to avoid partial matches on longer strings.
  // We will also manually validate the extracted year string.
  const regexC_generalized = /(?:^|[^0-9A-Za-z])([0-9OoilL]{1,2})[\s/|\\.-]+(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|SEPT|OCT|NOV|DEC)\.?[\s/|\\.-]+([0-9OoilL]{4})(?=$|[^0-9A-Za-z])/gi;
  const regexHybrid = /(?:^|[^0-9A-Za-z])([0-9OoilL]{1,2})[\s/|\\.-]+([0-9OoilL]{1,2}[A-Za-z]?)\s*[월月]?[\s/|\\.-]*(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|SEPT|OCT|NOV|DEC)\.?[\s/|\\.-]+([0-9OoilL]{4})(?=$|[^0-9A-Za-z])/gi;
  const regexA = /(?:^|[^0-9A-Za-z])([0-9OoilL]{4})[-./년年\s]+([0-9OoilL]{1,2})[-./월月\s]+([0-9OoilL]{1,2})(?:일日)?(?=$|[^0-9A-Za-z])/gi;
  const regexB = /(?:^|[^0-9A-Za-z])([0-9OoilL]{1,2})[-./\s]+([0-9OoilL]{1,2})[-./\s]+([0-9OoilL]{4})(?=$|[^0-9A-Za-z])/gi;

  function validateYearToken(yearStr: string): boolean {
    return yearStr.length === 4;
  }

  let lineOffset = 0;
  lines.forEach(line => {
    let match;
    
    regexHybrid.lastIndex = 0;
    while ((match = regexHybrid.exec(line)) !== null) {
      if (validateYearToken(match[4])) {
        const parsed = parseHybridMatch(match[1], match[2], match[3], match[4]);
        if (parsed) {
          matches.push({
            raw: match[0],
            startIndex: lineOffset + match.index,
            endIndex: lineOffset + match.index + match[0].length,
            type: 'hybrid',
            value: parsed.formatted
          });
        }
      }
      // To allow overlapping searches from different regexes, we don't mutate the string.
      // But we must move lastIndex manually if match[0] is empty, though here it's not.
    }
    
    regexC_generalized.lastIndex = 0;
    while ((match = regexC_generalized.exec(line)) !== null) {
      if (validateYearToken(match[3])) {
        // match[0] includes the lookbehind-like non-alphanumeric character if it's not start of string.
        // We can just parse the extracted groups to be safe, but parseDateString expects the whole text.
        // Let's re-construct the core match.
        const coreMatch = match[1] + " " + match[2] + " " + match[3];
        const parsed = parseDateString(coreMatch);
        if (parsed) {
          matches.push({
            raw: match[0],
            startIndex: lineOffset + match.index,
            endIndex: lineOffset + match.index + match[0].length,
            type: 'c_gen',
            value: parsed.formatted
          });
        }
      }
    }

    regexA.lastIndex = 0;
    while ((match = regexA.exec(line)) !== null) {
      if (validateYearToken(match[1])) {
        const coreMatch = match[1] + "-" + match[2] + "-" + match[3];
        const parsed = parseDateString(coreMatch);
        if (parsed) {
          matches.push({
            raw: match[0],
            startIndex: lineOffset + match.index,
            endIndex: lineOffset + match.index + match[0].length,
            type: 'a',
            value: parsed.formatted
          });
        }
      }
    }

    regexB.lastIndex = 0;
    while ((match = regexB.exec(line)) !== null) {
      if (validateYearToken(match[3])) {
        const coreMatch = match[1] + "-" + match[2] + "-" + match[3];
        const parsed = parseDateString(coreMatch);
        if (parsed) {
          matches.push({
            raw: match[0],
            startIndex: lineOffset + match.index,
            endIndex: lineOffset + match.index + match[0].length,
            type: 'b',
            value: parsed.formatted
          });
        }
      }
    }
    
    lineOffset += line.length + 1; // +1 for newline
  });

  // Filter overlapping spans: Prefer hybrid, then longest match.
  // A match is rejected if its span is completely contained inside another stronger match.
  const validMatches: CandidateMatch[] = [];
  
  for (const m of matches) {
    let isSubsumed = false;
    for (const other of matches) {
      if (m === other) continue;
      
      const isOverlap = (m.startIndex >= other.startIndex && m.startIndex < other.endIndex) ||
                        (m.endIndex > other.startIndex && m.endIndex <= other.endIndex);
                        
      if (isOverlap) {
        // If other is hybrid and m is not, other wins.
        if (other.type === 'hybrid' && m.type !== 'hybrid') {
          isSubsumed = true;
          break;
        }
        // If same type or neither is hybrid, longest wins.
        if (other.raw.length > m.raw.length) {
          isSubsumed = true;
          break;
        }
        // Tie-breaker: other started first
        if (other.raw.length === m.raw.length && other.startIndex < m.startIndex) {
          isSubsumed = true;
          break;
        }
      }
    }
    if (!isSubsumed) {
      validMatches.push(m);
    }
  }

  // Deduplicate by source span AND normalized value
  const uniqueCandidates = new Map<string, CandidateMatch>();
  for (const m of validMatches) {
    const key = `${m.startIndex}-${m.endIndex}-${m.value}`;
    if (!uniqueCandidates.has(key)) {
      uniqueCandidates.set(key, m);
    }
  }

  const bDate = birthDateStr ? new Date(birthDateStr) : null;
  const eDate = expiryDateStr ? new Date(expiryDateStr) : null;
  const now = new Date("2026-07-13T12:00:00");

  const finalValues = Array.from(uniqueCandidates.values()).map(m => m.value);
  // Remove duplicate values 
  const distinctValues = Array.from(new Set(finalValues));

  const valid = distinctValues.filter(cand => {
    if (cand === birthDateStr || cand === expiryDateStr) return false;
    
    const parts = cand.split("-").map(p => parseInt(p, 10));
    if (parts.length !== 3) return false;
    if (parts[0] < 1900 || parts[0] > 2100) return false;
    
    const cDate = new Date(parts[0], parts[1] - 1, parts[2]);
    if (isNaN(cDate.getTime())) return false;
    
    if (cDate > now) return false;
    if (bDate && cDate <= bDate) return false;
    if (eDate && cDate >= eDate) return false;

    return true;
  });

  if (valid.length === 1) {
    return valid[0];
  }
  return null;
}


type IssueDateExtractionResult = ReturnType<typeof extractPassportIssueDate>;

export interface PassportOcrResult {
  ocrStatus: OcrStatus;
  ocrData: PassportOcrData & { rawText?: string };
  ocrDiagnostic?: any;
  ocrConfidence: number;
  validationErrors: string[];
}

/**
 * Service to process Passport OCR
 */
export async function processPassportOcr(
  file: File,
  onProgress?: (step: string, progress: number) => void,
  abortSignal?: AbortSignal
): Promise<PassportOcrResult> {
  let preproc: any = null;
  let chnCrops: ChnRecoveryCropResult | null = null;
  const session = new OcrSession();
  let diagnostics: any = {
    generated: true,
    buildInfo: BUILD_INFO,
    createdAt: new Date().toISOString(),
    primaryAttempted: false,
    recoveryRequested: false,
    recoveryExecuted: false,
    aborted: false,
    completed: false,
    safeErrors: [],
    passes: []
  };

  try {
    // Step 1: Preprocessing
    onProgress?.("이미지 전처리 중...", 0.05);
    if (abortSignal?.aborted) throw new Error("OCR cancelled");
    preproc = await preprocessImage(file, { isPassport: true });
    
    const progressCallback = (update: OcrProgressUpdate) => {
      onProgress?.(update.status, update.progress);
    };

    if (abortSignal?.aborted) throw new Error("OCR cancelled");
    await session.init("eng", progressCallback);

    // Step 2: OCR on cropped MRZ area (primary path for maximum accuracy)
    onProgress?.("여권 하단 MRZ 영역 문자 인식 중...", 0.15);
    const mrzSource = preproc.croppedMrzBlob || preproc.preprocessedBlob;
    
    if (abortSignal?.aborted) throw new Error("OCR cancelled");
    let rawText = await session.recognize(mrzSource, {}, abortSignal);
    let parsed = parseTd3Mrz(rawText);
    let usedFallback = false;
    
    // If cropped area did not return a valid MRZ, try the full preprocessed image as a fallback
    if (!parsed) {
      if (abortSignal?.aborted) throw new Error("OCR cancelled");
      onProgress?.("전체 이미지에서 다시 분석하는 중...", 0.6);
      rawText = await session.recognize(preproc.preprocessedBlob, {}, abortSignal);
      parsed = parseTd3Mrz(rawText);
      usedFallback = true;
    }
    
    if (!parsed) {
      return {
        ocrStatus: "failed",
        ocrData: {
          rawText: rawText.substring(0, 1000), // Protect potential PII, but keep some raw for debug if needed
        },
        ocrConfidence: 0,
        validationErrors: ["여권 하단 MRZ 정보를 찾거나 파싱하지 못했습니다. 이미지 화질을 확인해 주세요."],
      };
    }

    // Step 3: Visual zone issue date extraction (Stage 1)
    let visualZoneText = "";
    if (preproc.croppedMrzBlob && !usedFallback) {
      onProgress?.("여권 발급일 판독을 위한 추가 분석 중...", 0.8);
      if (abortSignal?.aborted) throw new Error("OCR cancelled");
      visualZoneText = await session.recognize(preproc.preprocessedBlob, {}, abortSignal);
    } else {
      visualZoneText = rawText;
    }
    
    diagnostics.primaryAttempted = true;
    diagnostics.primaryRawFragment = visualZoneText.substring(0, 1000);
    
    let globalRes = extractGlobalEnglishIssueDate(visualZoneText, parsed.birthDate, parsed.passportExpiryDate);
    
    diagnostics.primaryParsedResult = globalRes;

    let issueDateResult: IssueDateExtractionResult = { value: "", confidence: "low", warnings: [] };
    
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
          issueDateResult.confidence = "medium";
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

    // Step 4: Strict Chinese-Passport Recovery Gate
    const needsChnRecovery = 
      (!issueDateResult.value || issueDateResult.confidence === "low") &&
      (parsed.nationality === "CHN" || parsed.mrzRaw.includes("CHN"));

    diagnostics.recoveryRequested = needsChnRecovery;
    if (needsChnRecovery && !abortSignal?.aborted) {
      onProgress?.("중국 여권 발급일 복구 분석 중...", 0.9);
      try {
        chnCrops = await createChnRecoveryCrops(file);
      } catch (err: any) {
        console.warn("CHN Recovery failed or unsupported:", err);
        diagnostics.passes.push({
          sourceMeta: "createChnRecoveryCrops",
          sourceCreated: false,
          recognitionStarted: false,
          error: err.message || "Crop creation failed"
        });
      }
      try {
        if (!chnCrops) throw new Error("No crop object available");
        
        let bestRecovery: IssueDateExtractionResult | null = null;


        diagnostics.recoveryGate = {
          country: parsed.nationality,
          primaryValue: issueDateResult.value,
          primaryConfidence: issueDateResult.confidence,
        };
        diagnostics.recoveryExecuted = true;

        const attemptRecovery = async (blob: Blob, psm: string, useWhitelist: boolean, sourceMeta: string) => {
          if (abortSignal?.aborted) return null;
          
          const previousParams = await session.getParameters();
          const prevPsm = previousParams.tessedit_pageseg_mode || '3';
          const prevWhitelist = previousParams.tessedit_char_whitelist || '';
          
          const options: any = { tessedit_pageseg_mode: psm };
          if (useWhitelist) {
            options.tessedit_char_whitelist = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz/.- ";
          }
          
          const passDiag: any = {
            sourceMeta,
            psmUsed: psm,
            whitelistUsed: useWhitelist,
            prevPsm,
            prevWhitelist
          };
          diagnostics.passes.push(passDiag);

          try {
            await session.setParameters(options);
            passDiag.recognitionStarted = true;
            const text = await session.recognize(blob, {}, abortSignal);
            passDiag.recognitionCompleted = true;
            passDiag.rawFragment = text ? text.substring(0, 100) : '';
            
            // Generate object URL for preview
            try { passDiag.previewUrl = URL.createObjectURL(blob); } catch (e) {}

            const result = extractPassportIssueDate(text, parsed?.passportExpiryDate);
            
            if (!result.value && parsed?.birthDate && parsed?.passportExpiryDate) {
               const strictCand = extractStrictChnRecoveryCandidate(text, parsed.birthDate, parsed.passportExpiryDate);
               if (strictCand) {
                  result.value = strictCand;
                  result.confidence = "medium";
                  result.warnings = [];
                  delete result.multipleCandidatesFound;
               }
            }

            passDiag.parsedResult = result;

            if (result.value) {
              result.warnings = result.warnings || [];
              if (!result.warnings.some(w => w.includes('중국 여권 발급일 영역에서 날짜를 복구했습니다.')) && !result.warnings.some(w => w.includes('중국 여권 발급일 위치 기반 복구 인식을 사용했습니다.'))) {
                 result.warnings.push('중국 여권 발급일 영역에서 날짜를 복구했습니다.');
              }
              (result as any)._internalSource = sourceMeta;
            }
            return result;
          } catch (e: any) {
            passDiag.error = e.message || 'Error';
            throw e;
          } finally {
            await session.setParameters({ 
              tessedit_pageseg_mode: prevPsm, 
              tessedit_char_whitelist: prevWhitelist 
            });
            const afterParams = await session.getParameters();
            passDiag.afterPsm = afterParams.tessedit_pageseg_mode;
            passDiag.afterWhitelist = afterParams.tessedit_char_whitelist;
          }
        };


        // Pass 1: Label and date block (PSM 11 - SPARSE_TEXT or PSM 6 - SINGLE_BLOCK)
        let recResult = await attemptRecovery(chnCrops.labelAndDateBlob, '11', false, 'label_date_std');
        if (!recResult?.value) {
           recResult = await attemptRecovery(chnCrops.redChannelLabelAndDateBlob, '11', false, 'label_date_red');
        }
        
        if (recResult?.value) {
          bestRecovery = recResult;
        } else {
          // Pass 2: Narrow issue-date row (PSM 7 - SINGLE_LINE, with whitelist)
          let narrowResult = await attemptRecovery(chnCrops.narrowRowBlob, '7', true, 'narrow_std');
          if (!narrowResult?.value) {
            narrowResult = await attemptRecovery(chnCrops.redChannelNarrowRowBlob, '7', true, 'narrow_red');
          }
          
          if (narrowResult?.value) {
            // Region fallback safety check
            if (
               narrowResult.value !== parsed.passportExpiryDate &&
               narrowResult.value !== parsed.birthDate &&
               (!parsed.birthDate || new Date(narrowResult.value) > new Date(parsed.birthDate)) &&
               (!parsed.passportExpiryDate || new Date(narrowResult.value) < new Date(parsed.passportExpiryDate)) &&
               new Date(narrowResult.value) <= new Date()
            ) {
              bestRecovery = narrowResult;
              if (!bestRecovery.warnings?.some(w => w.includes("복구 인식을 사용했습니다"))) {
                 bestRecovery.warnings = bestRecovery.warnings || [];
                 bestRecovery.warnings.push("중국 여권 발급일 위치 기반 복구 인식을 사용했습니다.");
              }
              // Force confidence to not exceed medium for region fallback
              if (bestRecovery.confidence === "high") bestRecovery.confidence = "medium";
            }
          }
        }
        
        // Merge primary and recovery
        if (bestRecovery?.value) {
           diagnostics.bestRecovery = bestRecovery;
           // We only run this block if primary was empty, invalid, ambiguous, or low confidence
           if (!issueDateResult.value || issueDateResult.confidence === "low") {
              issueDateResult = bestRecovery;
           }
        }

      } catch (err: any) {
        console.warn("CHN Recovery logic failed:", err);
        diagnostics.safeErrors.push(err.message || "CHN Recovery logic failed");
      }
    }
    
    if (abortSignal?.aborted) {
      diagnostics.aborted = true;
      throw new Error("OCR cancelled");
    }
    diagnostics.completed = true;
    onProgress?.("인식 결과 준비 완료", 1.0);

    const ocrStatus = parsed.isValid ? "completed" : "needs_review";
    const ocrConfidence = parsed.isValid ? 90 : 40;
    
    return {
      ocrStatus,
      ocrDiagnostic: diagnostics,
      ocrData: {
        fullName: parsed.fullName,
        surname: parsed.surname,
        givenNames: parsed.givenNames,
        birthDate: parsed.birthDate,
        nationality: parsed.nationality,
        sex: parsed.sex,
        passportNumber: parsed.passportNumber,
        passportExpiryDate: parsed.passportExpiryDate,
        passportIssueDate: issueDateResult.value,
        passportIssueDateConfidence: issueDateResult.confidence,
        passportIssueDateWarnings: issueDateResult.warnings,
        mrzRaw: parsed.mrzRaw,
        fieldValidation: parsed.fieldValidation,
      },
      ocrConfidence,
      validationErrors: parsed.validationErrors,
    };
  } catch (err: any) {
    console.error("Passport OCR processing failed:", err);
    diagnostics.safeErrors.push(err.message || "Unknown error");
    if (err.message === "OCR cancelled") diagnostics.aborted = true;
    return {
      ocrStatus: "failed",
      ocrDiagnostic: diagnostics,
      ocrData: {},
      ocrConfidence: 0,
      validationErrors: [err instanceof Error ? err.message : "알 수 없는 전처리/OCR 처리 오류"],
    };
  } finally {
    // Revoke object URLs to avoid memory leaks
    if (preproc?.preprocessedUrl) URL.revokeObjectURL(preproc.preprocessedUrl);
    if (preproc?.croppedMrzUrl) URL.revokeObjectURL(preproc.croppedMrzUrl);
    if (preproc?.originalUrl) URL.revokeObjectURL(preproc.originalUrl);
    if (chnCrops) cleanupChnRecoveryCrops(chnCrops);
    await session.terminate();
  }
}
