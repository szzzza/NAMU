import {
  analyzeRegionForGender,
  analyzeRegionForMarriage,
  GenderDetectionResult,
  MarriageDetectionResult
} from "./ocrMarkDetector";
import { runOcrOnImage } from "../services/ocr/ocrWorkerService";
import { fetchOcrApi } from "./ocrApiClient";

export interface OcrTestFieldResult {
  fieldKey: string;
  label: string;
  cropDataUrl: string;
  cropWidth: number;
  cropHeight: number;
  recognizedText: string;
  parsedValue: string;
  confidence: number;
  executionTimeMs: number;
  recognitionMode?: "text" | "choice";
  genderResult?: GenderDetectionResult;
  marriageResult?: MarriageDetectionResult;
  status: "success" | "warning" | "error";
  engine: "Gemini Vision AI (3.7 Flash)" | "Gemini Vision AI (Fallback)" | "Tesseract.js (Client)" | "Google Drive OCR" | "CV Mark Detector" | string;
  error?: string;
}

/**
 * Intelligent handwriting normalizer for dates (fixes common optical OCR artifacts like ["? -> 19)
 */
export function normalizeHandwrittenDate(raw: string): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();

  // 1. Direct standard date match (e.g. 2026.08.19, 2026-08-19, 2026/08/19)
  const directMatch = trimmed.match(/(\d{4})[.\-\s/](\d{1,2})[.\-\s/](\d{1,2})/);
  if (directMatch) {
    return `${directMatch[1]}-${directMatch[2].padStart(2, "0")}-${directMatch[3].padStart(2, "0")}`;
  }

  // 2. Optical glyph correction for handwritten numbers:
  // e.g. ["? -> 19, [“? -> 19, l|!I -> 1, ?qgp -> 9, oODQ -> 0, Ss -> 5, B -> 8
  const corrected = trimmed
    .replace(/[\[\]{}|!Iil“"”]/g, "1")
    .replace(/[?qgpP]/g, "9")
    .replace(/[oODQ]/g, "0")
    .replace(/[Ss]/g, "5")
    .replace(/[B]/g, "8");

  const fuzzyMatch = corrected.match(/(\d{4})[.\-\s/]+(\d{1,2})[.\-\s/]+(\d{1,2})/);
  if (fuzzyMatch) {
    const year = parseInt(fuzzyMatch[1], 10);
    const month = parseInt(fuzzyMatch[2], 10);
    const day = parseInt(fuzzyMatch[3], 10);
    if (year >= 1940 && year <= 2050 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }

  // 3. Fallback: Extract pure digits and check for 8-digit date (YYYYMMDD)
  const digitsOnly = corrected.replace(/\D/g, "");
  if (digitsOnly.length === 8 && (digitsOnly.startsWith("19") || digitsOnly.startsWith("20"))) {
    return `${digitsOnly.slice(0, 4)}-${digitsOnly.slice(4, 6)}-${digitsOnly.slice(6, 8)}`;
  }
  if (digitsOnly.length === 6) {
    return digitsOnly;
  }

  return null;
}

/**
 * Crops a normalized region (x, y, w, h in 0.0 ~ 1.0) from an HTMLImageElement to a high-res Canvas with margin padding.
 */
export function cropRegionToCanvas(
  sourceImage: HTMLImageElement,
  region: { x: number; y: number; w: number; h: number },
  scale: number = 3.0 // 3.0x scale for crisp handwriting strokes
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not get canvas 2d context");

  const naturalWidth = sourceImage.naturalWidth || sourceImage.width;
  const naturalHeight = sourceImage.naturalHeight || sourceImage.height;

  const sx = Math.max(0, Math.floor(region.x * naturalWidth));
  const sy = Math.max(0, Math.floor(region.y * naturalHeight));
  const sw = Math.min(naturalWidth - sx, Math.max(1, Math.floor(region.w * naturalWidth)));
  const sh = Math.min(naturalHeight - sy, Math.max(1, Math.floor(region.h * naturalHeight)));

  const pad = 12; // Add 12px white safety border so edge numbers aren't clipped by OCR
  const drawnW = Math.round(sw * scale);
  const drawnH = Math.round(sh * scale);

  canvas.width = drawnW + pad * 2;
  canvas.height = drawnH + pad * 2;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  // Pre-fill clean white background
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.drawImage(sourceImage, sx, sy, sw, sh, pad, pad, drawnW, drawnH);

  return canvas;
}

/**
 * Preprocesses a canvas for enhanced text OCR (Gentle adaptive contrast without destroying handwriting strokes)
 */
export function preprocessCanvasForOcr(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = imgData.data;

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    // Perceived Luminance
    let v = 0.299 * r + 0.587 * g + 0.114 * b;

    // Smooth sigmoidal stretch to preserve thin handwriting strokes
    if (v < 130) {
      v = Math.max(0, v * 0.75); // Darken ink
    } else if (v > 195) {
      v = 255; // Clean light background
    }

    data[i] = v;
    data[i + 1] = v;
    data[i + 2] = v;
  }

  ctx.putImageData(imgData, 0, 0);
}

/**
 * Internal helper to call Gemini Vision AI OCR for a cropped region.
 */
async function recognizeRegionWithGemini(
  cropDataUrl: string,
  fieldKey: string,
  fieldLabel: string,
  fieldType: "text" | "date" | "phone" | "choice",
  isChoice: boolean,
  choiceOptions?: string[],
  startTime: number = performance.now()
): Promise<OcrTestFieldResult | null> {
  try {
    const response = await fetchOcrApi("/api/ocr/recognize-region", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        imageBase64: cropDataUrl,
        fieldKey,
        fieldLabel,
        fieldType,
        recognitionMode: isChoice ? "choice" : "text",
        choiceOptions,
      }),
    });

    if (response.ok) {
      const data = await response.json();
      const rawText = (data.text || "").trim();
      const executionTimeMs = Math.round(performance.now() - startTime);

      let parsedValue = rawText;
      if (!isChoice && (fieldType === "date" || fieldKey.toLowerCase().includes("date") || fieldKey === "fillDate")) {
        const dateNorm = normalizeHandwrittenDate(rawText);
        if (dateNorm) parsedValue = dateNorm;
      }

      const hasContent = parsedValue.length > 0 && parsedValue !== "(공란)" && parsedValue !== "(인식된 내용 없음)";
      return {
        fieldKey,
        label: fieldLabel,
        cropDataUrl,
        cropWidth: 0,
        cropHeight: 0,
        recognizedText: rawText || "(인식된 내용 없음)",
        parsedValue: parsedValue || "(공란)",
        confidence: hasContent ? 0.98 : 0.2,
        executionTimeMs,
        recognitionMode: isChoice ? "choice" : "text",
        status: hasContent ? "success" : "warning",
        engine: "Gemini Vision AI (Fallback)",
      };
    }
  } catch (visionErr) {
    console.warn("Gemini Vision OCR API unavailable:", visionErr);
  }
  return null;
}

/**
 * Tests OCR recognition on a specific region.
 * Primary ("gemini" / "auto"): Runs Gemini Vision AI first for maximum handwriting/form accuracy.
 * Fallback: If Gemini is unavailable or returns empty, falls back to Tesseract.js / CV Mark Detector.
 */
export async function testSingleRegionRecognition(
  sourceImage: HTMLImageElement,
  region: { x: number; y: number; w: number; h: number },
  fieldKey: string,
  fieldLabel: string,
  fieldType: "text" | "date" | "phone" | "choice" = "text",
  enginePreference: "auto" | "gemini" | "tesseract" = "gemini",
  recognitionMode?: "text" | "choice",
  choiceOptions?: string[]
): Promise<OcrTestFieldResult> {
  const startTime = performance.now();

  // 1. Crop canvas (3x scale)
  const canvas = cropRegionToCanvas(sourceImage, region, 3.0);
  const cropDataUrl = canvas.toDataURL("image/png");
  const cropWidth = canvas.width;
  const cropHeight = canvas.height;

  const isChoice = recognitionMode === "choice" || fieldType === "choice";

  // 1. Primary Engine: Gemini Vision AI (if enginePreference is "gemini" or "auto")
  if (enginePreference === "gemini" || enginePreference === "auto") {
    const geminiRes = await recognizeRegionWithGemini(
      cropDataUrl,
      fieldKey,
      fieldLabel,
      fieldType,
      isChoice,
      choiceOptions,
      startTime
    );
    if (geminiRes) {
      geminiRes.cropWidth = cropWidth;
      geminiRes.cropHeight = cropHeight;
      geminiRes.engine = "Gemini Vision AI (3.7 Flash)";
      // Return Gemini result if valid or if gemini mode requested
      if (enginePreference === "gemini" || (geminiRes.status === "success" && geminiRes.parsedValue && geminiRes.parsedValue !== "(공란)")) {
        return geminiRes;
      }
    }
  }

  // 2. Fallback or Tesseract-only Engine: Tesseract.js & CV Mark Detector
  let localResult: OcrTestFieldResult | null = null;

  if (isChoice) {
    if (fieldKey === "customerGender") {
      try {
        const genderResult = await analyzeRegionForGender(sourceImage, region);
        const executionTimeMs = Math.round(performance.now() - startTime);
        const recognizedText = genderResult.gender || "미인식";
        const parsedValue = genderResult.gender || "";

        localResult = {
          fieldKey,
          label: fieldLabel,
          cropDataUrl,
          cropWidth,
          cropHeight,
          recognizedText: `[${recognizedText}] (좌측: ${(genderResult.leftInkRatio * 100).toFixed(1)}%, 우측: ${(genderResult.rightInkRatio * 100).toFixed(1)}%)`,
          parsedValue,
          confidence: genderResult.confidence,
          executionTimeMs,
          recognitionMode: "choice",
          genderResult,
          status: genderResult.gender ? "success" : "warning",
          engine: "CV Mark Detector",
        };
      } catch (err: any) {
        console.warn("Gender mark detector failed:", err);
      }
    } else if (fieldKey === "marriageStatus" || fieldKey === "maritalStatus") {
      try {
        const marriageResult = await analyzeRegionForMarriage(sourceImage, region);
        const executionTimeMs = Math.round(performance.now() - startTime);
        const recognizedText = marriageResult.status || "미인식";
        const parsedValue = marriageResult.status || "";

        localResult = {
          fieldKey,
          label: fieldLabel,
          cropDataUrl,
          cropWidth,
          cropHeight,
          recognizedText: `[${recognizedText}] (좌측(결혼): ${(marriageResult.leftInkRatio * 100).toFixed(1)}%, 우측(미혼): ${(marriageResult.rightInkRatio * 100).toFixed(1)}%)`,
          parsedValue,
          confidence: marriageResult.confidence,
          executionTimeMs,
          recognitionMode: "choice",
          marriageResult,
          status: marriageResult.status ? "success" : "warning",
          engine: "CV Mark Detector",
        };
      } catch (err: any) {
        console.warn("Marriage mark detector failed:", err);
      }
    }
  }

  if (!localResult) {
    // Client-side Tesseract.js (Enhanced with preprocessing + PSM 7)
    preprocessCanvasForOcr(canvas);
    const preprocessedBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), "image/png")
    );

    if (preprocessedBlob) {
      try {
        const rawText = await runOcrOnImage(
          preprocessedBlob,
          "kor+eng",
          undefined,
          undefined,
          { tessedit_pageseg_mode: "7" }
        );

        const executionTimeMs = Math.round(performance.now() - startTime);
        const cleanedRaw = rawText.trim().replace(/\n+/g, " ");
        let parsedValue = cleanedRaw;

        if (fieldType === "date" || fieldKey.toLowerCase().includes("date") || fieldKey === "fillDate") {
          const normDate = normalizeHandwrittenDate(cleanedRaw);
          if (normDate) parsedValue = normDate;
        } else if (fieldType === "phone" || fieldKey.toLowerCase().includes("contact") || fieldKey.toLowerCase().includes("phone")) {
          const phoneMatch = cleanedRaw.match(/(01[0-9]|0[2-6][0-9])[.\-\s]?(\d{3,4})[.\-\s]?(\d{4})/);
          if (phoneMatch) {
            parsedValue = `${phoneMatch[1]}-${phoneMatch[2]}-${phoneMatch[3]}`;
          }
        } else if (fieldKey === "bodyHeight") {
          const height3Match = cleanedRaw.match(/(1[3-9]\d|2[0-2]\d)\s*(cm)?/i);
          if (height3Match) {
            parsedValue = `${height3Match[1]} cm`;
          } else {
            const fuzzy = cleanedRaw.replace(/[+yYA\\|!]/g, "4");
            const fuzzy3 = fuzzy.match(/(1[3-9]\d|2[0-2]\d)\s*(cm)?/i);
            if (fuzzy3) {
              parsedValue = `${fuzzy3[1]} cm`;
            } else {
              const heightMatch = cleanedRaw.match(/(\d{2,3})\s*(cm)?/i);
              if (heightMatch) parsedValue = `${heightMatch[1]} cm`;
            }
          }
        } else if (fieldKey === "bodyWeight") {
          const weightMatch = cleanedRaw.match(/(\d{2,3})\s*(kg)?/i);
          if (weightMatch) parsedValue = `${weightMatch[1]} kg`;
        } else if (fieldKey === "registrationNumber") {
          parsedValue = cleanedRaw;
        } else if (fieldKey === "customerName") {
          parsedValue = cleanedRaw.replace(/^(성\s*명|이\s*름|성명|이름)[\s:：]*/g, "").trim();
        }

        const hasContent = parsedValue.length > 0;
        localResult = {
          fieldKey,
          label: fieldLabel,
          cropDataUrl,
          cropWidth,
          cropHeight,
          recognizedText: cleanedRaw || "(인식된 문자 없음)",
          parsedValue: parsedValue || "(공란)",
          confidence: hasContent ? 0.92 : 0.2,
          executionTimeMs,
          status: hasContent ? "success" : "warning",
          engine: "Tesseract.js (Client)",
        };
      } catch (ocrErr: any) {
        console.warn("Tesseract OCR error:", ocrErr);
      }
    }
  }

  // Check if local result produced a valid non-empty answer
  const isLocalValid =
    localResult &&
    localResult.parsedValue &&
    localResult.parsedValue.trim().length > 0 &&
    localResult.parsedValue !== "(공란)" &&
    localResult.parsedValue !== "(인식된 문자 없음)" &&
    localResult.status === "success";

  // If local Tesseract / CV succeeded, return immediately!
  if (isLocalValid) {
    return localResult;
  }

  // 3. Fallback: If local Tesseract failed/empty AND enginePreference is "auto" (or Gemini allowed)
  if (enginePreference !== "tesseract") {
    const geminiFallback = await recognizeRegionWithGemini(
      cropDataUrl,
      fieldKey,
      fieldLabel,
      fieldType,
      isChoice,
      choiceOptions,
      startTime
    );

    if (geminiFallback && geminiFallback.status === "success") {
      geminiFallback.cropWidth = cropWidth;
      geminiFallback.cropHeight = cropHeight;
      return geminiFallback;
    }
  }

  // If fallback also didn't get results, return local result (or warning object)
  return (
    localResult || {
      fieldKey,
      label: fieldLabel,
      cropDataUrl,
      cropWidth,
      cropHeight,
      recognizedText: "(인식된 내용 없음)",
      parsedValue: "(공란)",
      confidence: 0,
      executionTimeMs: Math.round(performance.now() - startTime),
      status: "warning",
      engine: "Tesseract.js (Client)",
    }
  );
}

