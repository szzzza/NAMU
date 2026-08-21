/**
 * Utility functions for analyzing cropped image regions (ink density, mark detection, gender circle detection)
 */

export interface GenderDetectionResult {
  gender: "남" | "여" | "남성" | "여성" | "male" | "female" | null;
  confidence: number;
  leftInkRatio: number;
  rightInkRatio: number;
  dominantSide: "left" | "right" | "equal";
  debugInfo?: string;
}

export interface MarriageDetectionResult {
  status: "결혼" | "미혼" | "기혼" | null;
  confidence: number;
  leftInkRatio: number;
  rightInkRatio: number;
  dominantSide: "left" | "right" | "equal";
  debugInfo?: string;
}

export interface BinaryChoiceResult {
  selectedOption: string | null;
  confidence: number;
  leftInkRatio: number;
  rightInkRatio: number;
  dominantSide: "left" | "right" | "equal";
  debugInfo?: string;
}

export interface ChoiceDetectionResult {
  selectedIndex: number; // 0 for option 1, 1 for option 2, etc.
  selectedLabel: string;
  confidence: number;
  inkRatios: number[];
}

/**
 * Generic binary choice detector (Left Option vs Right Option).
 * Analyzes relative ink density (checkmarks V, X, circles O, or filled boxes)
 * while filtering out table border lines and stray scribble artifacts below the baseline.
 */
export function detectBinaryChoiceFromImageData(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  leftLabel: string = "결혼",
  rightLabel: string = "미혼"
): BinaryChoiceResult {
  if (width <= 0 || height <= 0) {
    return {
      selectedOption: null,
      confidence: 0,
      leftInkRatio: 0,
      rightInkRatio: 0,
      dominantSide: "equal",
      debugInfo: "Invalid image dimensions",
    };
  }

  const imgData = ctx.getImageData(0, 0, width, height);
  const data = imgData.data;

  // 1. Calculate row-by-row horizontal ink density to identify & filter out table horizontal border lines
  const rowDarkCounts = new Int32Array(height);
  const DARK_THRESHOLD = 165;

  for (let y = 0; y < height; y++) {
    let darkInRow = 0;
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      if (data[idx + 3] < 50) continue;
      const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
      if (lum < DARK_THRESHOLD) darkInRow++;
    }
    rowDarkCounts[y] = darkInRow;
  }

  // 2. Identify the active vertical zone containing the checkbox choices (ignore bottom-most line/scribble if separated)
  // Check if there's a horizontal table line (> 40% dark across the row) near the bottom
  let effectiveHeight = height;
  for (let y = Math.floor(height * 0.5); y < height; y++) {
    if (rowDarkCounts[y] > width * 0.35) {
      // Found a continuous table line near the bottom! Cap analysis above it
      effectiveHeight = Math.max(Math.floor(height * 0.4), y - 1);
      break;
    }
  }

  // Split horizontally: Left half vs Right half
  const midX = Math.floor(width / 2);
  let leftDarkPixels = 0;
  let leftTotalPixels = 0;
  let rightDarkPixels = 0;
  let rightTotalPixels = 0;

  // Also specifically measure the Checkbox Zones (approx first 30% of left half and first 30% of right half)
  let leftBoxDark = 0;
  let leftBoxTotal = 0;
  let rightBoxDark = 0;
  let rightBoxTotal = 0;

  const leftBoxMaxX = Math.floor(width * 0.25);
  const rightBoxMinX = midX;
  const rightBoxMaxX = midX + Math.floor(width * 0.25);

  for (let y = 0; y < effectiveHeight; y++) {
    // Skip isolated table line rows
    if (rowDarkCounts[y] > width * 0.45) continue;

    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const r = data[idx];
      const g = data[idx + 1];
      const b = data[idx + 2];
      const a = data[idx + 3];

      if (a < 50) continue;

      const luminance = 0.299 * r + 0.587 * g + 0.114 * b;
      const isDark = luminance < DARK_THRESHOLD;

      if (x < midX) {
        leftTotalPixels++;
        if (isDark) leftDarkPixels++;
        if (x <= leftBoxMaxX) {
          leftBoxTotal++;
          if (isDark) leftBoxDark++;
        }
      } else {
        rightTotalPixels++;
        if (isDark) rightDarkPixels++;
        if (x >= rightBoxMinX && x <= rightBoxMaxX) {
          rightBoxTotal++;
          if (isDark) rightBoxDark++;
        }
      }
    }
  }

  const leftInkRatio = leftTotalPixels > 0 ? leftDarkPixels / leftTotalPixels : 0;
  const rightInkRatio = rightTotalPixels > 0 ? rightDarkPixels / rightTotalPixels : 0;

  const leftBoxRatio = leftBoxTotal > 0 ? leftBoxDark / leftBoxTotal : 0;
  const rightBoxRatio = rightBoxTotal > 0 ? rightBoxDark / rightBoxTotal : 0;

  // Primary signal: Checkbox Box relative ink density (where checkmark 'V' or 'X' is placed)
  const boxDiff = rightBoxRatio - leftBoxRatio;
  const generalDiff = rightInkRatio - leftInkRatio;

  let dominantSide: "left" | "right" | "equal" = "equal";
  let selectedOption: string | null = null;
  let confidence = 0;

  // If the right checkbox box has significantly more ink (e.g. checkmark V), right side wins
  if (boxDiff > 0.02 || (generalDiff > 0.015 && boxDiff >= 0)) {
    dominantSide = "right";
    selectedOption = rightLabel;
    confidence = Math.min(0.99, Number((0.75 + Math.abs(boxDiff) * 2).toFixed(2)));
  } else if (boxDiff < -0.02 || (generalDiff < -0.015 && boxDiff <= 0)) {
    dominantSide = "left";
    selectedOption = leftLabel;
    confidence = Math.min(0.99, Number((0.75 + Math.abs(boxDiff) * 2).toFixed(2)));
  } else if (generalDiff > 0.02) {
    dominantSide = "right";
    selectedOption = rightLabel;
    confidence = 0.70;
  } else if (generalDiff < -0.02) {
    dominantSide = "left";
    selectedOption = leftLabel;
    confidence = 0.70;
  } else {
    dominantSide = "equal";
    selectedOption = null;
    confidence = 0.3;
  }

  return {
    selectedOption,
    confidence,
    leftInkRatio: Number(leftInkRatio.toFixed(4)),
    rightInkRatio: Number(rightInkRatio.toFixed(4)),
    dominantSide,
    debugInfo: `${leftLabel}(좌: ${(leftInkRatio * 100).toFixed(1)}%, 체크박스: ${(leftBoxRatio * 100).toFixed(1)}%) vs ${rightLabel}(우: ${(rightInkRatio * 100).toFixed(1)}%, 체크박스: ${(rightBoxRatio * 100).toFixed(1)}%)`,
  };
}

/**
 * Analyzes a cropped canvas/image data of a "남  여" section and detects which option has a circle/mark.
 */
export function detectGenderCircleFromImageData(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number
): GenderDetectionResult {
  const binaryRes = detectBinaryChoiceFromImageData(ctx, width, height, "남", "여");
  return {
    gender: binaryRes.selectedOption as any,
    confidence: binaryRes.confidence,
    leftInkRatio: binaryRes.leftInkRatio,
    rightInkRatio: binaryRes.rightInkRatio,
    dominantSide: binaryRes.dominantSide,
    debugInfo: binaryRes.debugInfo,
  };
}

/**
 * Analyzes a cropped canvas/image data of a "결혼  미혼" section and detects which checkbox/circle has a mark.
 */
export function detectMarriageMarkFromImageData(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number
): MarriageDetectionResult {
  const binaryRes = detectBinaryChoiceFromImageData(ctx, width, height, "결혼", "미혼");
  return {
    status: binaryRes.selectedOption as any,
    confidence: binaryRes.confidence,
    leftInkRatio: binaryRes.leftInkRatio,
    rightInkRatio: binaryRes.rightInkRatio,
    dominantSide: binaryRes.dominantSide,
    debugInfo: binaryRes.debugInfo,
  };
}

/**
 * Helper to load an image element or slice a region from an image/canvas for Marriage detection
 */
export async function analyzeRegionForMarriage(
  sourceImage: HTMLImageElement | HTMLCanvasElement,
  region: { x: number; y: number; w: number; h: number }
): Promise<MarriageDetectionResult> {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Cannot get 2d canvas context");
  }

  const naturalWidth =
    "naturalWidth" in sourceImage ? sourceImage.naturalWidth : sourceImage.width;
  const naturalHeight =
    "naturalHeight" in sourceImage ? sourceImage.naturalHeight : sourceImage.height;

  const cropX = Math.floor(region.x * naturalWidth);
  const cropY = Math.floor(region.y * naturalHeight);
  const cropW = Math.max(1, Math.floor(region.w * naturalWidth));
  const cropH = Math.max(1, Math.floor(region.h * naturalHeight));

  canvas.width = cropW;
  canvas.height = cropH;

  ctx.drawImage(sourceImage, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);

  return detectMarriageMarkFromImageData(ctx, cropW, cropH);
}

/**
 * Helper to load an image element or slice a region from an image/canvas
 */
export async function analyzeRegionForGender(
  sourceImage: HTMLImageElement | HTMLCanvasElement,
  region: { x: number; y: number; w: number; h: number }
): Promise<GenderDetectionResult> {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Cannot get 2d canvas context");
  }

  const naturalWidth =
    "naturalWidth" in sourceImage ? sourceImage.naturalWidth : sourceImage.width;
  const naturalHeight =
    "naturalHeight" in sourceImage ? sourceImage.naturalHeight : sourceImage.height;

  const cropX = Math.floor(region.x * naturalWidth);
  const cropY = Math.floor(region.y * naturalHeight);
  const cropW = Math.max(1, Math.floor(region.w * naturalWidth));
  const cropH = Math.max(1, Math.floor(region.h * naturalHeight));

  canvas.width = cropW;
  canvas.height = cropH;

  // Draw the cropped region onto the in-memory canvas
  ctx.drawImage(sourceImage, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);

  return detectGenderCircleFromImageData(ctx, cropW, cropH);
}
