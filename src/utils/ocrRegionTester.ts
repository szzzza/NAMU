import {
  analyzeRegionForGender,
  analyzeRegionForMarriage,
  GenderDetectionResult,
  MarriageDetectionResult
} from "./ocrMarkDetector";
import { runOcrOnImage } from "../services/ocr/ocrWorkerService";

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
  engine: "Gemini Vision AI (3.7 Flash)" | "Tesseract.js (Client)" | "Google Drive OCR" | "CV Mark Detector";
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
 * Tests OCR recognition on a specific region using Gemini Vision AI (preferred) or Client Tesseract.js (fallback).
 */
export async function testSingleRegionRecognition(
  sourceImage: HTMLImageElement,
  region: { x: number; y: number; w: number; h: number },
  fieldKey: string,
  fieldLabel: string,
  fieldType: "text" | "date" | "phone" | "choice" = "text",
  enginePreference: "auto" | "gemini" | "tesseract" = "auto",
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

  // 2. If choice mode and tesseract/offline requested or dedicated gender/marriage detector
  if (isChoice && enginePreference === "tesseract") {
    if (fieldKey === "customerGender") {
      try {
        const genderResult = await analyzeRegionForGender(sourceImage, region);
        const executionTimeMs = Math.round(performance.now() - startTime);
        const recognizedText = genderResult.gender || "미인식";
        const parsedValue = genderResult.gender || "";

        return {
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

        return {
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

  // 3. Try Server-Side Gemini Vision AI (if not forced to tesseract)
  if (enginePreference !== "tesseract") {
    try {
      const response = await fetch("/api/ocr/recognize-region", {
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

        const hasContent = parsedValue.length > 0;
        return {
          fieldKey,
          label: fieldLabel,
          cropDataUrl,
          cropWidth,
          cropHeight,
          recognizedText: rawText || "(인식된 내용 없음)",
          parsedValue: parsedValue || "(공란)",
          confidence: hasContent ? 0.98 : 0.2,
          executionTimeMs,
          recognitionMode: isChoice ? "choice" : "text",
          status: hasContent ? "success" : "warning",
          engine: data.engine || "Gemini Vision AI",
        };
      }
    } catch (visionErr) {
      console.warn("Gemini Vision OCR API unavailable, falling back to local Tesseract/CV:", visionErr);
    }
  }

  // 4. Client-side Tesseract.js (Enhanced with gentle preprocessing + PSM 7 + fuzzy glyph recovery)
  preprocessCanvasForOcr(canvas);
  const preprocessedBlob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), "image/png")
  );

  if (!preprocessedBlob) {
    return {
      fieldKey,
      label: fieldLabel,
      cropDataUrl,
      cropWidth,
      cropHeight,
      recognizedText: "",
      parsedValue: "",
      confidence: 0,
      executionTimeMs: Math.round(performance.now() - startTime),
      status: "error",
      engine: "Tesseract.js (Client)",
      error: "이미지 크롭 데이터 생성 실패",
    };
  }

  try {
    // For single line field, use PSM 7 (Single text line) for highest accuracy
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

    // Field-specific cleanups & handwriting fuzzy restoration
    if (fieldType === "date" || fieldKey.toLowerCase().includes("date") || fieldKey === "fillDate") {
      const normDate = normalizeHandwrittenDate(cleanedRaw);
      if (normDate) {
        parsedValue = normDate;
      }
    } else if (fieldType === "phone" || fieldKey.toLowerCase().includes("contact") || fieldKey.toLowerCase().includes("phone")) {
      const phoneMatch = cleanedRaw.match(/(01[0-9]|0[2-6][0-9])[.\-\s]?(\d{3,4})[.\-\s]?(\d{4})/);
      if (phoneMatch) {
        parsedValue = `${phoneMatch[1]}-${phoneMatch[2]}-${phoneMatch[3]}`;
      }
    } else if (fieldKey === "bodyHeight") {
      // Prioritize 3 digits for height (e.g. 164 cm, 140~220cm)
      const height3Match = cleanedRaw.match(/(1[3-9]\d|2[0-2]\d)\s*(cm)?/i);
      if (height3Match) {
        parsedValue = `${height3Match[1]} cm`;
      } else {
        // Check for handwriting 4/9 glyph distortions (e.g. 16+, 16y, 16A, 16L -> 164)
        const fuzzy = cleanedRaw.replace(/[+yYA\\|!]/g, "4");
        const fuzzy3 = fuzzy.match(/(1[3-9]\d|2[0-2]\d)\s*(cm)?/i);
        if (fuzzy3) {
          parsedValue = `${fuzzy3[1]} cm`;
        } else {
          const heightMatch = cleanedRaw.match(/(\d{2,3})\s*(cm)?/i);
          if (heightMatch) {
            parsedValue = `${heightMatch[1]} cm`;
          }
        }
      }
    } else if (fieldKey === "bodyWeight") {
      const weightMatch = cleanedRaw.match(/(\d{2,3})\s*(kg)?/i);
      if (weightMatch) {
        parsedValue = `${weightMatch[1]} kg`;
      }
    } else if (fieldKey === "registrationNumber") {
      parsedValue = cleanedRaw;
    } else if (fieldKey === "customerName") {
      parsedValue = cleanedRaw.replace(/^(성\s*명|이\s*름|성명|이름)[\s:：]*/g, "").trim();
    } else if (fieldKey === "marriageStatus" || fieldKey === "maritalStatus") {
      try {
        const markRes = await analyzeRegionForMarriage(sourceImage, region);
        if (markRes.status) {
          parsedValue = markRes.status;
        } else if (cleanedRaw.includes("미혼")) {
          parsedValue = "미혼";
        } else if (cleanedRaw.includes("결혼") || cleanedRaw.includes("기혼")) {
          parsedValue = "결혼";
        } else {
          parsedValue = cleanedRaw;
        }
      } catch {
        parsedValue = cleanedRaw;
      }
    }

    const hasContent = parsedValue.length > 0;

    return {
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
    const executionTimeMs = Math.round(performance.now() - startTime);
    return {
      fieldKey,
      label: fieldLabel,
      cropDataUrl,
      cropWidth,
      cropHeight,
      recognizedText: "",
      parsedValue: "",
      confidence: 0,
      executionTimeMs,
      status: "error",
      engine: "Tesseract.js (Client)",
      error: ocrErr?.message || "OCR 문자 인식 실패",
    };
  }
}

