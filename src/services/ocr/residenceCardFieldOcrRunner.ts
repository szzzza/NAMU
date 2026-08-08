import { OcrSession } from "./ocrWorkerService";

export interface OcrPreprocessConfig {
  scale?: number;                     // Image enlargement factor (e.g., 4, 6)
  grayscale?: boolean;                // Grayscale preprocessing
  sharpen?: boolean;                  // Sharpening filter using spatial kernel
  highContrast?: boolean | { contrast: number }; // High contrast preprocessing
  binaryThreshold?: boolean | { type: "otsu" | "adaptive"; windowSize?: number; C?: number }; // Binary threshold type
  invert?: boolean;                   // Inverted binary threshold
}

export interface OcrCandidateConfig {
  name: string;                       // Candidate identifier (e.g. "candidate_grayscale_eng")
  label: string;                      // Display label (e.g. "6x Grayscale + Sharpening (eng)")
  languages?: string;                 // OCR language pack to use (e.g. "eng", "kor")
  tessedit_pageseg_mode?: string;     // Tesseract Page Segmentation Mode (PSM)
  tessedit_char_whitelist?: string;   // Tesseract character whitelist
  preprocess: OcrPreprocessConfig;    // Preprocessing configurations
}

export interface OcrCandidateResult {
  name: string;
  label: string;
  rawText: string;
  confidence: number;
  parsedValue: string;
  isValid: boolean;
  failureReason?: string;
  previewBlob: Blob;
}

export interface RunnerConfig {
  candidates: OcrCandidateConfig[];
  parserAndValidator: (rawText: string) => { isValid: boolean; parsedValue: string; error?: string };
  validResultFirst?: boolean;         // If true, selects the first valid candidate in the priority order
  confidenceFallback?: boolean;       // If true, falls back to the candidate with highest confidence if none is valid
}

export interface RunnerResult {
  candidates: OcrCandidateResult[];
  bestCandidate: OcrCandidateResult | null;
  selectedCandidateName: string;
  selectedCandidateLabel: string;
  parsedValue: string;
  isValid: boolean;
  failureReason?: string;
}

/**
 * Loads a Blob into an HTMLImageElement cleanly and handles revocation.
 */
function loadCropImage(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Failed to load crop image"));
    };
    img.src = url;
  });
}

/**
 * Grayscale conversion utilizing standard luma coefficients.
 */
function convertGrayscale(data: Uint8ClampedArray) {
  for (let i = 0; i < data.length; i += 4) {
    const gray = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
    data[i] = gray;
    data[i + 1] = gray;
    data[i + 2] = gray;
  }
}

/**
 * Sharpening using a standard 3x3 spatial sharpening kernel.
 */
function applySharpen(data: Uint8ClampedArray, width: number, height: number) {
  const input = new Uint8ClampedArray(data);
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) {
        const currentVal = input[idx + c];
        const topVal = input[((y - 1) * width + x) * 4 + c];
        const bottomVal = input[((y + 1) * width + x) * 4 + c];
        const leftVal = input[(y * width + (x - 1)) * 4 + c];
        const rightVal = input[(y * width + (x + 1)) * 4 + c];

        let sharpened = 5 * currentVal - topVal - bottomVal - leftVal - rightVal;
        if (sharpened < 0) sharpened = 0;
        if (sharpened > 255) sharpened = 255;
        data[idx + c] = sharpened;
      }
    }
  }
}

/**
 * Contrast enhancement utilizing a configurable contrast factor.
 */
function applyContrast(data: Uint8ClampedArray, contrast: number) {
  const factor = (259 * (contrast + 255)) / (255 * (259 - contrast));
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const gray = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    let adjusted = factor * (gray - 128) + 128;
    if (adjusted < 0) adjusted = 0;
    if (adjusted > 255) adjusted = 255;
    data[i] = adjusted;
    data[i + 1] = adjusted;
    data[i + 2] = adjusted;
  }
}

/**
 * Computes the optimal Otsu's threshold from pixel intensity histogram.
 */
function computeOtsuThreshold(data: Uint8ClampedArray): number {
  const histogram = new Array(256).fill(0);
  const total = data.length / 4;
  for (let i = 0; i < data.length; i += 4) {
    const gray = Math.round(0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]);
    histogram[gray]++;
  }
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * histogram[i];
  let sumB = 0;
  let wB = 0;
  let wF = 0;
  let maxVariance = 0;
  let threshold = 128;
  for (let i = 0; i < 256; i++) {
    wB += histogram[i];
    if (wB === 0) continue;
    wF = total - wB;
    if (wF === 0) break;
    sumB += i * histogram[i];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const varianceBetween = wB * wF * (mB - mF) * (mB - mF);
    if (varianceBetween > maxVariance) {
      maxVariance = varianceBetween;
      threshold = i;
    }
  }
  return threshold;
}

/**
 * Binarizes the image using Otsu's thresholding.
 */
function applyOtsuBinary(data: Uint8ClampedArray, invertBg: boolean = true) {
  const threshold = computeOtsuThreshold(data);
  for (let i = 0; i < data.length; i += 4) {
    const gray = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
    const val = gray >= threshold ? 255 : 0;
    data[i] = val;
    data[i + 1] = val;
    data[i + 2] = val;
  }
  if (invertBg) {
    let blackCount = 0;
    let whiteCount = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] === 0) blackCount++;
      else whiteCount++;
    }
    if (blackCount > whiteCount) {
      for (let i = 0; i < data.length; i += 4) {
        data[i] = 255 - data[i];
        data[i + 1] = 255 - data[i + 1];
        data[i + 2] = 255 - data[i + 2];
      }
    }
  }
}

/**
 * Adaptive Thresholding using an integral image approach for local thresholding.
 */
function applyAdaptiveThreshold(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  windowSize: number,
  C: number,
  invert: boolean
) {
  const grays = new Float32Array(width * height);
  for (let i = 0; i < data.length; i += 4) {
    grays[i / 4] = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
  }
  const integral = new Float64Array(width * height);
  for (let y = 0; y < height; y++) {
    let sum = 0;
    for (let x = 0; x < width; x++) {
      sum += grays[y * width + x];
      if (y === 0) {
        integral[y * width + x] = sum;
      } else {
        integral[y * width + x] = integral[(y - 1) * width + x] + sum;
      }
    }
  }
  const halfWin = Math.floor(windowSize / 2);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const gray = grays[y * width + x];
      const x1 = Math.max(0, x - halfWin);
      const y1 = Math.max(0, y - halfWin);
      const x2 = Math.min(width - 1, x + halfWin);
      const y2 = Math.min(height - 1, y + halfWin);
      const count = (x2 - x1 + 1) * (y2 - y1 + 1);
      let sum = integral[y2 * width + x2];
      if (x1 > 0) sum -= integral[y2 * width + (x1 - 1)];
      if (y1 > 0) sum -= integral[(y1 - 1) * width + x2];
      if (x1 > 0 && y1 > 0) sum += integral[(y1 - 1) * width + (x1 - 1)];
      const avg = sum / count;
      let val = (gray >= avg - C) ? 255 : 0;
      if (invert) {
        val = 255 - val;
      }
      data[idx] = val;
      data[idx + 1] = val;
      data[idx + 2] = val;
    }
  }
}

/**
 * Explicitly inverts color channels.
 */
function invertData(data: Uint8ClampedArray) {
  for (let i = 0; i < data.length; i += 4) {
    data[i] = 255 - data[i];
    data[i + 1] = 255 - data[i + 1];
    data[i + 2] = 255 - data[i + 2];
  }
}

/**
 * Preprocesses a crop blob based on the configurations specified.
 */
export async function preprocessImageForCandidate(
  cropBlob: Blob,
  preprocess: OcrPreprocessConfig
): Promise<Blob> {
  const img = await loadCropImage(cropBlob);
  const scale = preprocess.scale ?? 1;
  const width = img.width * scale;
  const height = img.height * scale;

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not get canvas context");

  ctx.drawImage(img, 0, 0, img.width, img.height, 0, 0, width, height);
  const imgData = ctx.getImageData(0, 0, width, height);
  const data = imgData.data;

  // 1. Grayscale
  if (preprocess.grayscale) {
    convertGrayscale(data);
  }

  // 2. Sharpening (optional filtering)
  if (preprocess.sharpen) {
    applySharpen(data, width, height);
  }

  // 3. High Contrast
  if (preprocess.highContrast) {
    const contrastVal = typeof preprocess.highContrast === "object" ? preprocess.highContrast.contrast : 2.5;
    applyContrast(data, contrastVal);
  }

  // 4. Binary Threshold or Adaptive Threshold
  if (preprocess.binaryThreshold) {
    if (typeof preprocess.binaryThreshold === "object" && preprocess.binaryThreshold.type === "adaptive") {
      const windowSize = preprocess.binaryThreshold.windowSize ?? 15;
      const C = preprocess.binaryThreshold.C ?? 10;
      applyAdaptiveThreshold(data, width, height, windowSize, C, !!preprocess.invert);
    } else {
      // Default to Otsu
      applyOtsuBinary(data, !preprocess.invert);
      if (preprocess.invert) {
        invertData(data);
      }
    }
  } else if (preprocess.invert) {
    invertData(data);
  }

  ctx.putImageData(imgData, 0, 0);

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error("Failed to create blob"));
    }, "image/png", 1.0);
  });
}

/**
 * Core Residence Card field OCR runner that handles preprocessing, Tesseract
 * OCR candidates execution, and candidate selection strategies.
 */
export async function runResidenceCardFieldOcr(
  cropBlob: Blob,
  config: RunnerConfig,
  providedSession?: OcrSession,
  onProgress?: (step: string, progress: number) => void
): Promise<RunnerResult> {
  const candidatesResults: OcrCandidateResult[] = [];
  const internalSessions: { [lang: string]: OcrSession } = {};

  try {
    for (let i = 0; i < config.candidates.length; i++) {
      const cand = config.candidates[i];
      const lang = cand.languages ?? "eng";

      onProgress?.(`[${i + 1}/${config.candidates.length}] ${cand.label} 전처리 및 OCR 인식 중...`, (i / config.candidates.length) * 0.95);

      // 1. Preprocessing the candidate image
      let preprocessedBlob: Blob;
      try {
        preprocessedBlob = await preprocessImageForCandidate(cropBlob, cand.preprocess);
      } catch (e: any) {
        candidatesResults.push({
          name: cand.name,
          label: cand.label,
          rawText: "",
          confidence: 0,
          parsedValue: "",
          isValid: false,
          failureReason: `Preprocessing failed: ${e.message}`,
          previewBlob: cropBlob
        });
        continue;
      }

      // 2. Session setup
      let session: OcrSession;
      if (providedSession) {
        session = providedSession;
        try {
          await session.init(lang);
        } catch (e) {
          if (!internalSessions[lang]) {
            internalSessions[lang] = new OcrSession();
          }
          session = internalSessions[lang];
          await session.init(lang);
        }
      } else {
        if (!internalSessions[lang]) {
          internalSessions[lang] = new OcrSession();
        }
        session = internalSessions[lang];
        await session.init(lang);
      }

      // 3. Parameter optimization
      try {
        const tParams: Record<string, string> = {};
        if (cand.tessedit_pageseg_mode) {
          tParams["tessedit_pageseg_mode"] = cand.tessedit_pageseg_mode;
        }
        if (cand.tessedit_char_whitelist !== undefined) {
          tParams["tessedit_char_whitelist"] = cand.tessedit_char_whitelist;
        }
        if (Object.keys(tParams).length > 0) {
          await session.setParameters(tParams);
        }
      } catch (e: any) {
        console.warn(`Failed to set Tesseract parameters for candidate ${cand.name}:`, e);
      }

      // 4. OCR execution
      let rawText = "";
      let confidence = 0;
      let isValid = false;
      let parsedValue = "";
      let failureReason: string | undefined;

      try {
        const ocrRes = await session.recognizeWithConfidence(preprocessedBlob);
        rawText = ocrRes.text.trim();
        confidence = ocrRes.confidence;

        // 5. Apply custom parsing and validation
        const validation = config.parserAndValidator(rawText);
        isValid = validation.isValid;
        parsedValue = validation.parsedValue;
        if (!isValid) {
          failureReason = validation.error || "파싱/유효성 검증 실패";
        }
      } catch (e: any) {
        failureReason = `OCR 인식 실패: ${e.message}`;
      }

      candidatesResults.push({
        name: cand.name,
        label: cand.label,
        rawText,
        confidence,
        parsedValue,
        isValid,
        failureReason,
        previewBlob: preprocessedBlob
      });
    }
  } finally {
    // Graceful termination of internal sessions to prevent memory leaks
    for (const lang of Object.keys(internalSessions)) {
      try {
        await internalSessions[lang].terminate();
      } catch (e) {
        console.error(`Failed to terminate internal OCR session for ${lang}:`, e);
      }
    }
  }

  // Selection Strategy Evaluation
  let bestCandidate: OcrCandidateResult | null = null;

  if (config.validResultFirst !== false) {
    // Select first valid candidate by priority (order of the candidates array)
    const firstValid = candidatesResults.find((c) => c.isValid);
    if (firstValid) {
      bestCandidate = firstValid;
    }
  }

  if (!bestCandidate) {
    if (config.confidenceFallback !== false && candidatesResults.length > 0) {
      // Confidence-based fallback (highest confidence among all candidates)
      let maxConf = -1;
      let bestByConf = candidatesResults[0];
      for (const res of candidatesResults) {
        if (res.confidence > maxConf) {
          maxConf = res.confidence;
          bestByConf = res;
        }
      }
      bestCandidate = bestByConf;
    } else if (candidatesResults.length > 0) {
      bestCandidate = candidatesResults[0];
    }
  }

  const selectedName = bestCandidate ? bestCandidate.name : "None";
  const selectedLabel = bestCandidate ? bestCandidate.label : "없음";
  const finalValue = bestCandidate ? bestCandidate.parsedValue : "";
  const finalIsValid = bestCandidate ? bestCandidate.isValid : false;
  const finalFailureReason = bestCandidate ? bestCandidate.failureReason : "실행된 OCR 후보 없음";

  onProgress?.("OCR 분석 완료", 1.0);

  return {
    candidates: candidatesResults,
    bestCandidate,
    selectedCandidateName: selectedName,
    selectedCandidateLabel: selectedLabel,
    parsedValue: finalValue,
    isValid: finalIsValid,
    failureReason: finalIsValid ? undefined : finalFailureReason
  };
}
