import { OcrSession } from "./ocrWorkerService";
import { cropResidenceCardFields } from "./residenceCardFieldCropper";
import { loadOpenCv } from "./opencvLoader";
import { runRobustIssueDateOcr } from "./robustIssueDateOcr";

// --- Similarity metrics moved from ResidenceCardUploadModal to avoid circular dependencies ---

export function isNationalityMatch(ocrEng: string, adminEng: string): boolean {
  if (!ocrEng || !adminEng) return false;
  const normOcr = ocrEng.toUpperCase().replace(/[^A-Z\s]/g, " ").replace(/\s+/g, " ").trim();
  const normAdmin = adminEng.toUpperCase().replace(/[^A-Z\s]/g, " ").replace(/\s+/g, " ").trim();
  if (normOcr === normAdmin) return true;
  const noSpaceOcr = normOcr.replace(/\s/g, "");
  const noSpaceAdmin = normAdmin.replace(/\s/g, "");
  return noSpaceOcr === noSpaceAdmin && noSpaceOcr.length > 0;
}

export function cleanNationalityString(str: string): string {
  if (!str) return "";
  return str.toUpperCase().replace(/[^A-Z]/g, "");
}

export function getLevenshteinDistance(s1: string, s2: string): number {
  const m = s1.length;
  const n = s2.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));

  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (s1[i - 1] === s2[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1];
      } else {
        dp[i][j] = Math.min(
          dp[i - 1][j] + 1,    // deletion
          dp[i][j - 1] + 1,    // insertion
          dp[i - 1][j - 1] + 1 // substitution
        );
      }
    }
  }
  return dp[m][n];
}

export function getLevenshteinSimilarity(s1: string, s2: string): number {
  if (s1.length === 0 && s2.length === 0) return 1.0;
  if (s1.length === 0 || s2.length === 0) return 0.0;
  const dist = getLevenshteinDistance(s1, s2);
  return 1.0 - dist / Math.max(s1.length, s2.length);
}

export function getBigrams(s: string): string[] {
  const bigrams: string[] = [];
  for (let i = 0; i < s.length - 1; i++) {
    bigrams.push(s.slice(i, i + 2));
  }
  return bigrams;
}

export function getBigramSimilarity(s1: string, s2: string): number {
  if (s1.length < 2 || s2.length < 2) {
    if (s1 === s2 && s1.length > 0) return 1.0;
    return 0.0;
  }
  const b1 = getBigrams(s1);
  const b2 = getBigrams(s2);
  
  const map2 = new Map<string, number>();
  for (const bg of b2) {
    map2.set(bg, (map2.get(bg) || 0) + 1);
  }
  
  let intersection = 0;
  for (const bg of b1) {
    const count = map2.get(bg) || 0;
    if (count > 0) {
      intersection++;
      map2.set(bg, count - 1);
    }
  }
  return (2.0 * intersection) / (b1.length + b2.length);
}

export function getCombinedSimilarity(s1: string, s2: string): number {
  const levSim = getLevenshteinSimilarity(s1, s2);
  const bigramSim = getBigramSimilarity(s1, s2);
  return (levSim + bigramSim) / 2;
}

export function getLCSLength(s1: string, s2: string): number {
  const m = s1.length;
  const n = s2.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (s1[i - 1] === s2[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
      }
    }
  }
  return dp[m][n];
}

export function getLCSSimilarity(s1: string, s2: string): number {
  if (s1.length === 0 || s2.length === 0) return 0.0;
  const lcs = getLCSLength(s1, s2);
  return (2 * lcs) / (s1.length + s2.length);
}

// --- Parsers ---

export function parseAlienRegistrationNumber(rawText: string): string {
  if (!rawText) return "";
  const cleaned = rawText.replace(/[^0-9-]/g, "").trim();
  const parts = cleaned.split("-");
  if (parts.length === 2 && parts[0].length === 6 && parts[1].length === 7) {
    return cleaned;
  }
  const digits = cleaned.replace(/[^0-9]/g, "");
  if (digits.length === 13) {
    return `${digits.slice(0, 6)}-${digits.slice(6)}`;
  }
  return "";
}

export function parseGender(rawText: string, parsedRegNum: string): string {
  if (parsedRegNum) {
    const seventhDigit = parsedRegNum.replace("-", "").charAt(6);
    if (["1", "3", "5", "7", "9"].includes(seventhDigit)) return "남성";
    if (["2", "4", "6", "8", "0"].includes(seventhDigit)) return "여성";
  }
  const cleaned = rawText.replace(/[^A-Za-z]/g, "").toUpperCase();
  if (cleaned.includes("FEMALE") || cleaned.includes("F") || cleaned === "여" || cleaned === "여성") return "여성";
  if (cleaned.includes("MALE") || cleaned.includes("M") || cleaned === "남" || cleaned === "남성") return "남성";
  return "";
}

export function parseFullName(rawText: string): string {
  if (!rawText) return "";
  let name = rawText.trim();
  name = name.toUpperCase();
  name = name.replace(/[^A-Z\s,-]/g, " ");
  name = name.replace(/\s+/g, " ").trim();
  return name;
}

export function parseNationality(rawText: string): string {
  if (!rawText) return "";
  let nat = rawText.trim();
  nat = nat.toUpperCase();
  nat = nat.replace(/[^A-Z\s]/g, " ");
  nat = nat.replace(/\s+/g, " ").trim();
  return nat;
}

export function parseStatusOfStayFromRaw(rawText: string): string {
  if (!rawText) return "";
  const visaPattern = /[A-HJKM-O][-\s]?[0-9]?[-\s]?[0-9]?/gi;
  const matches = rawText.match(visaPattern);
  if (matches && matches.length > 0) {
    const match = matches[0].toUpperCase().replace(/\s+/g, "");
    if (/^[A-HJKM-O]$/.test(match)) {
      return match;
    }
    if (/^[A-HJKM-O][0-9]$/.test(match)) {
      return `${match.slice(0, 1)}-${match.slice(1)}`;
    }
    if (/^[A-HJKM-O][0-9][0-9]$/.test(match)) {
      return `${match.slice(0, 1)}-${match.slice(1)}`;
    }
    if (/^[A-HJKM-O]-[0-9]$/.test(match)) {
      return match;
    }
    if (/^[A-HJKM-O]-[0-9][0-9]$/.test(match)) {
      return match;
    }
  }
  return "";
}

export function parseStatusOfStay(rawText: string): string {
  return parseStatusOfStayFromRaw(rawText);
}

export function parseIssueDate(rawText: string): string {
  if (!rawText) return "";
  const cleaned = rawText.trim().replace(/^[^0-9]+|[^0-9]+$/g, "");
  
  const dotRegex = /^(\d{4})\s*\.\s*(\d{2})\s*\.\s*(\d{2})$/;
  const dashRegex = /^(\d{4})\s*-\s*(\d{2})\s*-\s*(\d{2})$/;
  const spaceRegex = /^(\d{4})\s+(\d{2})\s+(\d{2})$/;
  const plainRegex = /^(\d{4})(\d{2})(\d{2})$/;

  let match = cleaned.match(dotRegex) || cleaned.match(dashRegex) || cleaned.match(spaceRegex);
  if (match) {
    const year = parseInt(match[1], 10);
    const month = parseInt(match[2], 10);
    const day = parseInt(match[3], 10);
    return formatValidDate(year, month, day);
  }

  const digits = cleaned.replace(/[^0-9]/g, "");
  if (digits.length === 8) {
    match = digits.match(plainRegex);
    if (match) {
      const year = parseInt(match[1], 10);
      const month = parseInt(match[2], 10);
      const day = parseInt(match[3], 10);
      return formatValidDate(year, month, day);
    }
  }

  const fourTwoTwoRegex = /(\d{4})[^0-9]+(\d{1,2})[^0-9]+(\d{1,2})/;
  const lazyMatch = cleaned.match(fourTwoTwoRegex);
  if (lazyMatch) {
    const year = parseInt(lazyMatch[1], 10);
    const month = parseInt(lazyMatch[2], 10);
    const day = parseInt(lazyMatch[3], 10);
    return formatValidDate(year, month, day);
  }

  return "";
}

function formatValidDate(year: number, month: number, day: number): string {
  if (year >= 1900 && year <= 2100 && month >= 1 && month <= 12) {
    const daysInMonth = [31, (year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0)) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    if (day >= 1 && day <= daysInMonth[month - 1]) {
      const monthStr = month < 10 ? `0${month}` : `${month}`;
      const dayStr = day < 10 ? `0${day}` : `${day}`;
      return `${year}-${monthStr}-${dayStr}`;
    }
  }
  return "";
}

// --- Preprocessing & Verification Helpers ---

export function loadCropImage(blob: Blob): Promise<HTMLImageElement> {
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

export function computeOtsuThreshold(data: Uint8ClampedArray): number {
  const histogram = new Array(256).fill(0);
  const total = data.length / 4;
  for (let i = 0; i < data.length; i += 4) {
    const gray = Math.round(0.2126 * data[i] + 0.7152 * data[i+1] + 0.0722 * data[i+2]);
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

export async function checkCropVisibilityAndVariation(blob: Blob, rect: { width: number; height: number }): Promise<{ isValid: boolean; error?: string }> {
  if (rect.width <= 0 || rect.height <= 0) {
    return { isValid: false, error: `Invalid crop dimensions: ${rect.width}x${rect.height}` };
  }
  if (rect.width < 40 || rect.height < 15) {
    return { isValid: false, error: `Crop dimensions too small: ${rect.width}x${rect.height} (required at least 40x15)` };
  }
  try {
    const img = await loadCropImage(blob);
    const canvas = document.createElement("canvas");
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return { isValid: false, error: "Canvas context not available" };
    ctx.drawImage(img, 0, 0);
    const imgData = ctx.getImageData(0, 0, img.width, img.height);
    const data = imgData.data;
    let minVal = 255;
    let maxVal = 0;
    for (let i = 0; i < data.length; i += 4) {
      const gray = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
      if (gray < minVal) minVal = gray;
      if (gray > maxVal) maxVal = gray;
    }
    if (maxVal - minVal < 15) {
      return { isValid: false, error: `No visible pixel variation detected in crop (intensity range: ${Math.round(maxVal - minVal)})` };
    }
    return { isValid: true };
  } catch (e: any) {
    return { isValid: false, error: `Failed to load or validate crop image: ${e.message}` };
  }
}

export async function createOcrCandidates(blob: Blob): Promise<{ grayscale: Blob, highContrast: Blob, binary: Blob }> {
  const img = await loadCropImage(blob);
  const scale = 4;
  const width = img.width * scale;
  const height = img.height * scale;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not get canvas context");

  const toBlob = (canvasElement: HTMLCanvasElement): Promise<Blob> => {
    return new Promise((resolve, reject) => {
      canvasElement.toBlob((b) => {
        if (b) resolve(b);
        else reject(new Error("Failed to create blob"));
      }, "image/png", 1.0);
    });
  };

  // 1. Grayscale
  ctx.drawImage(img, 0, 0, img.width, img.height, 0, 0, width, height);
  const imgData1 = ctx.getImageData(0, 0, width, height);
  const data1 = imgData1.data;
  for (let i = 0; i < data1.length; i += 4) {
    const gray = 0.2126 * data1[i] + 0.7152 * data1[i+1] + 0.0722 * data1[i+2];
    data1[i] = gray;
    data1[i+1] = gray;
    data1[i+2] = gray;
  }
  ctx.putImageData(imgData1, 0, 0);
  const grayscaleBlob = await toBlob(canvas);

  // 2. High Contrast
  ctx.drawImage(img, 0, 0, img.width, img.height, 0, 0, width, height);
  const imgData2 = ctx.getImageData(0, 0, width, height);
  const data2 = imgData2.data;
  const contrast = 2.5;
  const factor = (259 * (contrast + 255)) / (255 * (259 - contrast));
  for (let i = 0; i < data2.length; i += 4) {
    const gray = 0.2126 * data2[i] + 0.7152 * data2[i+1] + 0.0722 * data2[i+2];
    let adjusted = factor * (gray - 128) + 128;
    if (adjusted < 0) adjusted = 0;
    if (adjusted > 255) adjusted = 255;
    data2[i] = adjusted;
    data2[i+1] = adjusted;
    data2[i+2] = adjusted;
  }
  ctx.putImageData(imgData2, 0, 0);
  const highContrastBlob = await toBlob(canvas);

  // 3. Binary-threshold using Otsu's thresholding
  ctx.drawImage(img, 0, 0, img.width, img.height, 0, 0, width, height);
  const imgData3 = ctx.getImageData(0, 0, width, height);
  const data3 = imgData3.data;
  const otsuThreshold = computeOtsuThreshold(data3);
  for (let i = 0; i < data3.length; i += 4) {
    const gray = 0.2126 * data3[i] + 0.7152 * data3[i+1] + 0.0722 * data3[i+2];
    const binary = gray >= otsuThreshold ? 255 : 0;
    data3[i] = binary;
    data3[i+1] = binary;
    data3[i+2] = binary;
  }
  let blackCount = 0;
  let whiteCount = 0;
  for (let i = 0; i < data3.length; i += 4) {
    if (data3[i] === 0) blackCount++;
    else whiteCount++;
  }
  if (blackCount > whiteCount) {
    for (let i = 0; i < data3.length; i += 4) {
      data3[i] = 255 - data3[i];
      data3[i+1] = 255 - data3[i+1];
      data3[i+2] = 255 - data3[i+2];
    }
  }
  ctx.putImageData(imgData3, 0, 0);
  const binaryBlob = await toBlob(canvas);

  return { grayscale: grayscaleBlob, highContrast: highContrastBlob, binary: binaryBlob };
}

export async function createHighContrastGrayscaleNationalityCandidate(paddedCropBlob: Blob): Promise<Blob> {
  const img = await loadCropImage(paddedCropBlob);
  const scale = 4;
  const width = img.width * scale;
  const height = img.height * scale;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not get canvas context");

  const toBlob = (canvasElement: HTMLCanvasElement): Promise<Blob> => {
    return new Promise((resolve, reject) => {
      canvasElement.toBlob((b) => {
        if (b) resolve(b);
        else reject(new Error("Failed to create blob"));
      }, "image/png", 1.0);
    });
  };

  ctx.drawImage(img, 0, 0, img.width, img.height, 0, 0, width, height);
  const imgData = ctx.getImageData(0, 0, width, height);
  const data = imgData.data;
  const contrast = 2.5;
  const factor = (259 * (contrast + 255)) / (255 * (259 - contrast));
  for (let i = 0; i < data.length; i += 4) {
    const gray = 0.2126 * data[i] + 0.7152 * data[i+1] + 0.0722 * data[i+2];
    let adjusted = factor * (gray - 128) + 128;
    if (adjusted < 0) adjusted = 0;
    if (adjusted > 255) adjusted = 255;
    data[i] = adjusted;
    data[i+1] = adjusted;
    data[i+2] = adjusted;
  }
  ctx.putImageData(imgData, 0, 0);
  return await toBlob(canvas);
}

export async function createRedChannelNationalityCandidate(paddedCropBlob: Blob): Promise<Blob> {
  const img = await loadCropImage(paddedCropBlob);
  const cv = await loadOpenCv();
  const tempCanvas = document.createElement("canvas");
  tempCanvas.width = img.width;
  tempCanvas.height = img.height;
  const tempCtx = tempCanvas.getContext("2d");
  if (!tempCtx) throw new Error("Could not get temp canvas context");
  tempCtx.drawImage(img, 0, 0);
  const imgData = tempCtx.getImageData(0, 0, img.width, img.height);
  const redMat = new cv.Mat(img.height, img.width, cv.CV_8UC1);
  const redData = new Uint8Array(img.width * img.height);
  for (let i = 0; i < imgData.data.length; i += 4) {
    redData[i / 4] = imgData.data[i];
  }
  redMat.data.set(redData);
  const claheMat = new cv.Mat();
  try {
    const clahe = new cv.CLAHE(2.0, new cv.Size(8, 8));
    clahe.apply(redMat, claheMat);
    clahe.delete();
  } catch (e) {
    console.warn("OpenCV CLAHE failed or not supported, falling back to equalizeHist", e);
    try {
      cv.equalizeHist(redMat, claheMat);
    } catch (e2) {
      console.warn("equalizeHist failed, using raw channel", e2);
      redMat.copyTo(claheMat);
    }
  }
  const enlarged = new cv.Mat();
  const dsize = new cv.Size(img.width * 4, img.height * 4);
  cv.resize(claheMat, enlarged, dsize, 0, 0, cv.INTER_CUBIC);
  const finalRgba = new cv.Mat();
  cv.cvtColor(enlarged, finalRgba, cv.COLOR_GRAY2RGBA);
  const resultCanvas = document.createElement("canvas");
  resultCanvas.width = img.width * 4;
  resultCanvas.height = img.height * 4;
  const resultCtx = resultCanvas.getContext("2d");
  if (!resultCtx) throw new Error("Could not get result canvas context");
  const finalImgData = new ImageData(new Uint8ClampedArray(finalRgba.data), finalRgba.cols, finalRgba.rows);
  resultCtx.putImageData(finalImgData, 0, 0);
  const resultBlob = await new Promise<Blob>((resolve, reject) => {
    resultCanvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error("Failed to create red-channel nationality candidate blob"));
    }, "image/png", 1.0);
  });
  redMat.delete();
  claheMat.delete();
  enlarged.delete();
  finalRgba.delete();
  return resultBlob;
}

export async function createGreenChannelNationalityCandidate(paddedCropBlob: Blob): Promise<Blob> {
  const img = await loadCropImage(paddedCropBlob);
  const cv = await loadOpenCv();
  const tempCanvas = document.createElement("canvas");
  tempCanvas.width = img.width;
  tempCanvas.height = img.height;
  const tempCtx = tempCanvas.getContext("2d");
  if (!tempCtx) throw new Error("Could not get temp canvas context");
  tempCtx.drawImage(img, 0, 0);
  const imgData = tempCtx.getImageData(0, 0, img.width, img.height);
  const greenMat = new cv.Mat(img.height, img.width, cv.CV_8UC1);
  const greenData = new Uint8Array(img.width * img.height);
  for (let i = 0; i < imgData.data.length; i += 4) {
    greenData[i / 4] = imgData.data[i + 1];
  }
  greenMat.data.set(greenData);
  const claheMat = new cv.Mat();
  try {
    const clahe = new cv.CLAHE(2.0, new cv.Size(8, 8));
    clahe.apply(greenMat, claheMat);
    clahe.delete();
  } catch (e) {
    console.warn("OpenCV CLAHE failed or not supported, falling back to equalizeHist", e);
    try {
      cv.equalizeHist(greenMat, claheMat);
    } catch (e2) {
      console.warn("equalizeHist failed, using raw channel", e2);
      greenMat.copyTo(claheMat);
    }
  }
  const enlarged = new cv.Mat();
  const dsize = new cv.Size(img.width * 4, img.height * 4);
  cv.resize(claheMat, enlarged, dsize, 0, 0, cv.INTER_CUBIC);
  const finalRgba = new cv.Mat();
  cv.cvtColor(enlarged, finalRgba, cv.COLOR_GRAY2RGBA);
  const resultCanvas = document.createElement("canvas");
  resultCanvas.width = img.width * 4;
  resultCanvas.height = img.height * 4;
  const resultCtx = resultCanvas.getContext("2d");
  if (!resultCtx) throw new Error("Could not get result canvas context");
  const finalImgData = new ImageData(new Uint8ClampedArray(finalRgba.data), finalRgba.cols, finalRgba.rows);
  resultCtx.putImageData(finalImgData, 0, 0);
  const resultBlob = await new Promise<Blob>((resolve, reject) => {
    resultCanvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error("Failed to create green-channel nationality candidate blob"));
    }, "image/png", 1.0);
  });
  greenMat.delete();
  claheMat.delete();
  enlarged.delete();
  finalRgba.delete();
  return resultBlob;
}

export async function createOriginalColorNationalityCandidate(paddedCropBlob: Blob): Promise<Blob> {
  const img = await loadCropImage(paddedCropBlob);
  const cv = await loadOpenCv();
  const tempCanvas = document.createElement("canvas");
  tempCanvas.width = img.width;
  tempCanvas.height = img.height;
  const tempCtx = tempCanvas.getContext("2d");
  if (!tempCtx) throw new Error("Could not get temp canvas context");
  tempCtx.drawImage(img, 0, 0);
  const imgData = tempCtx.getImageData(0, 0, img.width, img.height);
  const src = new cv.Mat(img.height, img.width, cv.CV_8UC4);
  src.data.set(imgData.data);
  const enlarged = new cv.Mat();
  const dsize = new cv.Size(img.width * 4, img.height * 4);
  cv.resize(src, enlarged, dsize, 0, 0, cv.INTER_CUBIC);
  const kernel = cv.matFromArray(3, 3, cv.CV_32F, [0, -1, 0, -1, 5, -1, 0, -1, 0]);
  const sharpened = new cv.Mat();
  cv.filter2D(enlarged, sharpened, -1, kernel);
  const finalRgba = new cv.Mat();
  cv.cvtColor(sharpened, finalRgba, cv.COLOR_RGBA2BGRA);
  const resultCanvas = document.createElement("canvas");
  resultCanvas.width = img.width * 4;
  resultCanvas.height = img.height * 4;
  const resultCtx = resultCanvas.getContext("2d");
  if (!resultCtx) throw new Error("Could not get result canvas context");
  const finalImgData = new ImageData(new Uint8ClampedArray(finalRgba.data), finalRgba.cols, finalRgba.rows);
  resultCtx.putImageData(finalImgData, 0, 0);
  const resultBlob = await new Promise<Blob>((resolve, reject) => {
    resultCanvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error("Failed to create original-color nationality candidate blob"));
    }, "image/png", 1.0);
  });
  src.delete();
  enlarged.delete();
  kernel.delete();
  sharpened.delete();
  finalRgba.delete();
  return resultBlob;
}

// --- MAIN RUNNER FUNCTION ---

export async function runResidenceCardFrontOcr(params: {
  frontPreparedFile: Blob;
  docType: "registration" | "residence" | "permanent";
  layoutVersion: "modern" | "legacy";
  regions: any[];
  nationalities: any[];
  onProgress?: (stepText: string, progressVal: number) => void;
  checkCancelled: () => boolean;
  onPreviewUrlCreated?: (url: string) => void; // for cleanup management
}) {
  const { frontPreparedFile, docType, layoutVersion, regions, nationalities, onProgress, checkCancelled, onPreviewUrlCreated } = params;

  const updateProgress = (stepText: string, progressVal: number) => {
    if (onProgress) onProgress(stepText, progressVal);
  };

  updateProgress("앞면 개별 필드 크롭 및 OCR 분석 준비 중...", 10);

  // 1. Crop fields
  const crops = await cropResidenceCardFields(frontPreparedFile, docType, "front", regions);
  if (checkCancelled()) throw new Error("Cancelled");

  // 2. Load prepared image dimensions
  const preparedImg = new Image();
  await new Promise<void>((resolve) => {
    preparedImg.onload = () => resolve();
    preparedImg.onerror = () => resolve();
    preparedImg.src = URL.createObjectURL(frontPreparedFile);
  });
  const preparedWidth = preparedImg.width || 0;
  const preparedHeight = preparedImg.height || 0;
  URL.revokeObjectURL(preparedImg.src);

  // 3. Pre-validate crops for diagnostics
  const fieldCropMetadata: Record<string, { rect: { x: number; y: number; width: number; height: number }; previewUrl: string; isValid: boolean; error?: string }> = {};
  for (const crop of crops) {
    if (crop.fieldName === "alienRegistrationNumber" || crop.fieldName === "issueDate" || crop.fieldName === "nationality") {
      const validation = await checkCropVisibilityAndVariation(crop.blob, crop.rect);
      const previewUrl = URL.createObjectURL(crop.blob);
      if (onPreviewUrlCreated) onPreviewUrlCreated(previewUrl);
      fieldCropMetadata[crop.fieldName] = {
        rect: crop.rect,
        previewUrl,
        isValid: validation.isValid,
        error: validation.error
      };
    }
  }

  updateProgress("앞면 필드별 Tesseract 인식 시작...", 20);

  // 4. Initialize sequential session
  const session = new OcrSession();
  const rawOcrMap: Record<string, { text: string; confidence: number; error?: string }> = {};

  try {
    await session.init("kor+eng");
    
    let cropIndex = 0;
    let statusOfStayCropBlob: Blob | null = null;
    let statusOfStayCropRect: any = null;
    let alienRegNumCropBlob: Blob | null = null;
    let alienRegNumCropRect: any = null;
    let issueDateCropBlob: Blob | null = null;
    let issueDateCropRect: any = null;
    let nationalityCropBlob: Blob | null = null;
    let nationalityCropRect: any = null;

    for (const crop of crops) {
      if (checkCancelled()) {
        await session.terminate();
        throw new Error("Cancelled");
      }
      
      updateProgress(`필드 인식 중: ${crop.fieldName}...`, 20 + Math.round((cropIndex / crops.length) * 45));
      
      if (crop.fieldName === "statusOfStay") {
        statusOfStayCropBlob = crop.blob;
        statusOfStayCropRect = crop.rect;
        cropIndex++;
        continue;
      }
      if (crop.fieldName === "alienRegistrationNumber") {
        alienRegNumCropBlob = crop.blob;
        alienRegNumCropRect = crop.rect;
        cropIndex++;
        continue;
      }
      if (crop.fieldName === "issueDate") {
        issueDateCropBlob = crop.blob;
        issueDateCropRect = crop.rect;
        cropIndex++;
        continue;
      }
      if (crop.fieldName === "nationality") {
        nationalityCropBlob = crop.blob;
        nationalityCropRect = crop.rect;
        cropIndex++;
        continue;
      }

      try {
        const ocrRes = await session.recognizeWithConfidence(crop.blob);
        rawOcrMap[crop.fieldName] = {
          text: ocrRes.text.trim(),
          confidence: ocrRes.confidence
        };
      } catch (err: any) {
        console.error(`Field OCR failed for ${crop.fieldName}:`, err);
        rawOcrMap[crop.fieldName] = {
          text: "",
          confidence: 0,
          error: err?.message || "인식 실패"
        };
      }
      cropIndex++;
    }

    // --- Process statusOfStay ---
    let statusOfStayResults: any[] = [];
    let statusOfStayCropError: string | null = null;
    let statusOfStayCropWidth = 0;
    let statusOfStayCropHeight = 0;

    if (statusOfStayCropBlob && statusOfStayCropRect && !checkCancelled()) {
      statusOfStayCropWidth = statusOfStayCropRect.width;
      statusOfStayCropHeight = statusOfStayCropRect.height;
      const validation = await checkCropVisibilityAndVariation(statusOfStayCropBlob, statusOfStayCropRect);
      if (!validation.isValid) {
        statusOfStayCropError = validation.error || "체류자격 이미지 유효성 검사 실패";
      } else {
        try {
          const { grayscale, highContrast, binary } = await createOcrCandidates(statusOfStayCropBlob);
          const grayscaleUrl = URL.createObjectURL(grayscale);
          const highContrastUrl = URL.createObjectURL(highContrast);
          const binaryUrl = URL.createObjectURL(binary);
          if (onPreviewUrlCreated) {
            onPreviewUrlCreated(grayscaleUrl);
            onPreviewUrlCreated(highContrastUrl);
            onPreviewUrlCreated(binaryUrl);
          }

          let c1Text = "";
          let c1Conf = 0;
          try {
            await session.setParameters({ tessedit_pageseg_mode: "7", tessedit_char_whitelist: "" });
            const c1Res = await session.recognizeWithConfidence(grayscale);
            c1Text = c1Res.text.trim();
            c1Conf = c1Res.confidence;
          } catch (e) {
            console.error("Candidate 1 failed", e);
          }
          statusOfStayResults.push({
            name: "candidate_grayscale_kor_eng",
            label: "Grayscale (kor+eng)",
            rawText: c1Text,
            confidence: c1Conf,
            parsedValue: parseStatusOfStayFromRaw(c1Text),
            previewUrl: grayscaleUrl
          });

          await session.setParameters({ tessedit_pageseg_mode: "3", tessedit_char_whitelist: "" });

          const engSession = new OcrSession();
          try {
            await engSession.init("eng");

            let c2Text = "";
            let c2Conf = 0;
            try {
              await engSession.setParameters({ tessedit_pageseg_mode: "7", tessedit_char_whitelist: "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-()" });
              const c2Res = await engSession.recognizeWithConfidence(highContrast);
              c2Text = c2Res.text.trim();
              c2Conf = c2Res.confidence;
            } catch (e) {
              console.error("Candidate 2 failed", e);
            }
            statusOfStayResults.push({
              name: "candidate_high_contrast_eng",
              label: "High-Contrast (eng)",
              rawText: c2Text,
              confidence: c2Conf,
              parsedValue: parseStatusOfStayFromRaw(c2Text),
              previewUrl: highContrastUrl
            });

            let c3Text = "";
            let c3Conf = 0;
            try {
              await engSession.setParameters({ tessedit_pageseg_mode: "7", tessedit_char_whitelist: "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-()" });
              const c3Res = await engSession.recognizeWithConfidence(binary);
              c3Text = c3Res.text.trim();
              c3Conf = c3Res.confidence;
            } catch (e) {
              console.error("Candidate 3 failed", e);
            }
            statusOfStayResults.push({
              name: "candidate_binary_threshold_eng",
              label: "Binary-Threshold (eng)",
              rawText: c3Text,
              confidence: c3Conf,
              parsedValue: parseStatusOfStayFromRaw(c3Text),
              previewUrl: binaryUrl
            });
          } finally {
            await engSession.terminate();
          }
        } catch (err: any) {
          console.error("Status of Stay OCR strategy failed:", err);
          statusOfStayCropError = err?.message || "다각도 OCR 전처리 실패";
        }
      }
    } else {
      statusOfStayCropError = "체류자격(statusOfStay) 크롭 영역을 생성하지 못했습니다.";
    }

    // --- Process alienRegistrationNumber ---
    let alienRegNumResults: any[] = [];
    let alienRegNumCropError: string | null = null;
    let alienRegNumCropWidth = 0;
    let alienRegNumCropHeight = 0;

    const validateAndFormatRegNumCandidate = (rawText: string) => {
      const cleaned = rawText.replace(/[^0-9-]/g, "").trim();
      const digits = cleaned.replace(/[^0-9]/g, "");
      if (digits.length === 13) {
        return { isValid: true, parsedValue: `${digits.slice(0, 6)}-${digits.slice(6)}` };
      }
      return { isValid: false, parsedValue: "" };
    };

    if (alienRegNumCropBlob && alienRegNumCropRect && !checkCancelled()) {
      alienRegNumCropWidth = alienRegNumCropRect.width;
      alienRegNumCropHeight = alienRegNumCropRect.height;
      const validation = await checkCropVisibilityAndVariation(alienRegNumCropBlob, alienRegNumCropRect);
      if (!validation.isValid) {
        alienRegNumCropError = validation.error || "외국인등록번호 이미지 유효성 검사 실패";
      } else {
        try {
          const { grayscale, highContrast, binary } = await createOcrCandidates(alienRegNumCropBlob);
          const grayscaleUrl = URL.createObjectURL(grayscale);
          const highContrastUrl = URL.createObjectURL(highContrast);
          const binaryUrl = URL.createObjectURL(binary);
          if (onPreviewUrlCreated) {
            onPreviewUrlCreated(grayscaleUrl);
            onPreviewUrlCreated(highContrastUrl);
            onPreviewUrlCreated(binaryUrl);
          }

          const regNumEngSession = new OcrSession();
          try {
            await regNumEngSession.init("eng");
            await regNumEngSession.setParameters({ tessedit_pageseg_mode: "7", tessedit_char_whitelist: "0123456789-" });

            let c1Text = "";
            let c1Conf = 0;
            try {
              const c1Res = await regNumEngSession.recognizeWithConfidence(grayscale);
              c1Text = c1Res.text.trim();
              c1Conf = c1Res.confidence;
            } catch (e) {
              console.error("RegNum Candidate 1 failed", e);
            }
            const c1Validation = validateAndFormatRegNumCandidate(c1Text);
            alienRegNumResults.push({
              name: "candidate_grayscale_eng",
              label: "Grayscale (eng)",
              rawText: c1Text,
              confidence: c1Conf,
              parsedValue: c1Validation.parsedValue,
              isValid: c1Validation.isValid,
              previewUrl: grayscaleUrl
            });

            let c2Text = "";
            let c2Conf = 0;
            try {
              const c2Res = await regNumEngSession.recognizeWithConfidence(highContrast);
              c2Text = c2Res.text.trim();
              c2Conf = c2Res.confidence;
            } catch (e) {
              console.error("RegNum Candidate 2 failed", e);
            }
            const c2Validation = validateAndFormatRegNumCandidate(c2Text);
            alienRegNumResults.push({
              name: "candidate_high_contrast_eng",
              label: "High-Contrast (eng)",
              rawText: c2Text,
              confidence: c2Conf,
              parsedValue: c2Validation.parsedValue,
              isValid: c2Validation.isValid,
              previewUrl: highContrastUrl
            });

            let c3Text = "";
            let c3Conf = 0;
            try {
              const c3Res = await regNumEngSession.recognizeWithConfidence(binary);
              c3Text = c3Res.text.trim();
              c3Conf = c3Res.confidence;
            } catch (e) {
              console.error("RegNum Candidate 3 failed", e);
            }
            const c3Validation = validateAndFormatRegNumCandidate(c3Text);
            alienRegNumResults.push({
              name: "candidate_binary_threshold_eng",
              label: "Binary-Threshold (eng)",
              rawText: c3Text,
              confidence: c3Conf,
              parsedValue: c3Validation.parsedValue,
              isValid: c3Validation.isValid,
              previewUrl: binaryUrl
            });
          } finally {
            await regNumEngSession.terminate();
          }
        } catch (err: any) {
          console.error("Alien Registration Number OCR strategy failed:", err);
          alienRegNumCropError = err?.message || "다각도 OCR 전처리 실패";
        }
      }
    } else {
      alienRegNumCropError = "외국인등록번호 크롭 영역을 생성하지 못했습니다.";
    }

    // --- Process issueDate ---
    let issueDateResults: any[] = [];
    let issueDateCropError: string | null = null;
    let issueDateCropWidth = 0;
    let issueDateCropHeight = 0;
    let robustOcrRes: any = null;

    if (issueDateCropBlob && issueDateCropRect && !checkCancelled()) {
      issueDateCropWidth = issueDateCropRect.width;
      issueDateCropHeight = issueDateCropRect.height;
      try {
        const fakeSessionRef = { current: 1 }; // dummy session ref to comply with signature
        robustOcrRes = await runRobustIssueDateOcr(
          frontPreparedFile,
          issueDateCropRect,
          preparedWidth,
          preparedHeight,
          1,
          fakeSessionRef
        );
        issueDateResults = robustOcrRes.candidates;
        issueDateCropError = robustOcrRes.diagnostics.failureReason;
      } catch (err: any) {
        console.error("Robust issueDate OCR failed:", err);
        issueDateCropError = err?.message || "발급일자 고도화 분석 실패";
      }
    } else {
      issueDateCropError = "발급일자 크롭 영역을 생성하지 못했습니다.";
    }

    await session.terminate();

    if (checkCancelled()) throw new Error("Cancelled");

    // --- Process nationality ---
    let nationalityResults: any[] = [];
    let nationalityCropError: string | null = null;
    let nationalityCropWidth = 0;
    let nationalityCropHeight = 0;

    if (nationalityCropBlob && nationalityCropRect && !checkCancelled()) {
      nationalityCropWidth = nationalityCropRect.width;
      nationalityCropHeight = nationalityCropRect.height;
      const validation = await checkCropVisibilityAndVariation(nationalityCropBlob, nationalityCropRect);
      if (!validation.isValid) {
        nationalityCropError = validation.error || "국적 이미지 유효성 검사 실패";
      } else {
        try {
          const grayscale = await createHighContrastGrayscaleNationalityCandidate(nationalityCropBlob);
          const redChannel = await createRedChannelNationalityCandidate(nationalityCropBlob);
          const greenChannel = await createGreenChannelNationalityCandidate(nationalityCropBlob);
          const originalColor = await createOriginalColorNationalityCandidate(nationalityCropBlob);

          const grayscaleUrl = URL.createObjectURL(grayscale);
          const redUrl = URL.createObjectURL(redChannel);
          const greenUrl = URL.createObjectURL(greenChannel);
          const originalUrl = URL.createObjectURL(originalColor);
          if (onPreviewUrlCreated) {
            onPreviewUrlCreated(grayscaleUrl);
            onPreviewUrlCreated(redUrl);
            onPreviewUrlCreated(greenUrl);
            onPreviewUrlCreated(originalUrl);
          }

          const nationalityEngSession = new OcrSession();
          try {
            await nationalityEngSession.init("eng");

            const processCandidate = async (blob: Blob, name: string, label: string, previewUrl: string) => {
              let text = "";
              let conf = 0;
              try {
                await nationalityEngSession.setParameters({ tessedit_pageseg_mode: "7", tessedit_char_whitelist: "ABCDEFGHIJKLMNOPQRSTUVWXYZ " });
                const res = await nationalityEngSession.recognizeWithConfidence(blob);
                text = res.text.trim();
                conf = res.confidence;
              } catch (e: any) {
                console.error(`Candidate ${label} recognition failed:`, e);
              }
              const normalized = text.toUpperCase().replace(/[^A-Z\s]/g, " ").replace(/\s+/g, " ").trim();
              nationalityResults.push({ name, label, rawText: text, confidence: conf, parsedValue: normalized, previewUrl });
            };

            await processCandidate(originalColor, "candidate_original_color", "4x original color + light sharpening", originalUrl);
            await processCandidate(redChannel, "candidate_red_channel", "4x red channel + CLAHE", redUrl);
            await processCandidate(greenChannel, "candidate_green_channel", "4x green channel + CLAHE", greenUrl);
            await processCandidate(grayscale, "candidate_high_contrast_grayscale", "4x high-contrast grayscale", grayscaleUrl);
          } finally {
            await nationalityEngSession.terminate();
          }
        } catch (err: any) {
          console.error("Nationality OCR strategy failed:", err);
          nationalityCropError = err?.message || "다각도 OCR 전처리 실패";
        }
      }
    } else {
      nationalityCropError = "국적 크롭 영역을 생성하지 못했습니다.";
    }

    // --- SELECTION LOGIC ---
    // 1. Alien Reg Number Selection
    const validRegNumCandidates = alienRegNumResults.filter(c => c.isValid);
    let bestRegNumCandidate = null;
    let parsedRegNum = "";
    let regNumConf = 0;
    let rawRegNum = "";

    if (validRegNumCandidates.length > 0) {
      bestRegNumCandidate = validRegNumCandidates[0];
      parsedRegNum = bestRegNumCandidate.parsedValue;
      regNumConf = bestRegNumCandidate.confidence;
      rawRegNum = bestRegNumCandidate.rawText;
    } else if (alienRegNumResults.length > 0) {
      let highestConfCandidate = alienRegNumResults[0];
      for (let i = 1; i < alienRegNumResults.length; i++) {
        if (alienRegNumResults[i].confidence > highestConfCandidate.confidence) {
          highestConfCandidate = alienRegNumResults[i];
        }
      }
      bestRegNumCandidate = highestConfCandidate;
      rawRegNum = bestRegNumCandidate.rawText;
      regNumConf = bestRegNumCandidate.confidence;
      parsedRegNum = "";
    }

    let regNumError = "";
    if (alienRegNumCropError) {
      regNumError = alienRegNumCropError;
    } else if (!parsedRegNum) {
      regNumError = "외국인등록번호 13자리를 감지하지 못했습니다.";
    }
    const regNumMeta = fieldCropMetadata["alienRegistrationNumber"];
    const regNumFailureReason = regNumMeta && !regNumMeta.isValid ? regNumMeta.error : (regNumError || null);

    const newDiagnostics: Record<string, any> = {};

    newDiagnostics.alienRegistrationNumber = {
      rawText: rawRegNum,
      parsedValue: parsedRegNum,
      confidence: regNumConf,
      error: regNumError || (regNumMeta && !regNumMeta.isValid ? regNumMeta.error : undefined),
      layoutVersion,
      preparedImageSize: `${preparedWidth}x${preparedHeight}`,
      cropCoordinates: regNumMeta ? { x: regNumMeta.rect.x, y: regNumMeta.rect.y } : null,
      cropDimensions: regNumMeta ? { width: regNumMeta.rect.width, height: regNumMeta.rect.height } : null,
      cropPreviewUrl: regNumMeta ? regNumMeta.previewUrl : null,
      failureReason: regNumFailureReason,
      selectedCandidate: bestRegNumCandidate ? bestRegNumCandidate.name : "None",
      selectedCandidateLabel: bestRegNumCandidate ? bestRegNumCandidate.label : "없음",
      candidates: alienRegNumResults.map(c => ({
        name: c.name,
        label: c.label,
        rawText: c.rawText,
        confidence: c.confidence,
        parsedValue: c.parsedValue,
        previewUrl: c.previewUrl || ""
      }))
    };

    // 2. Gender Selection
    const rawGender = rawOcrMap.gender?.text || "";
    const parsedGender = parseGender(rawGender, parsedRegNum);
    const genderConf = rawOcrMap.gender?.confidence || 0;
    let genderError = "";
    if (parsedGender !== "남성" && parsedGender !== "여성") {
      genderError = "성별(남성/여성)을 인식하지 못했으며 등록번호에서 추출할 수 없습니다.";
    }
    newDiagnostics.gender = {
      rawText: rawGender,
      parsedValue: parsedGender,
      confidence: genderConf,
      error: genderError || undefined
    };

    // 3. Full Name Selection
    const rawFullName = rawOcrMap.fullName?.text || "";
    const parsedFullName = parseFullName(rawFullName);
    const fullNameConf = rawOcrMap.fullName?.confidence || 0;
    let fullNameError = "";
    if (!parsedFullName || parsedFullName.length < 2) {
      fullNameError = "성명(영문 대문자 2자 이상)을 감지하지 못했습니다.";
    }
    newDiagnostics.fullName = {
      rawText: rawFullName,
      parsedValue: parsedFullName,
      confidence: fullNameConf,
      error: fullNameError || undefined
    };

    // 4. Nationality Selection
    let selectedCandidate = null;
    let matchedNat = null;
    let bestScore = 0;
    let secondBestScore = 0;
    let matchMethod = "None";
    let rejectionReason: string | null = null;
    let scoresList: any[] = [];

    for (const cand of nationalityResults) {
      const normOcr = cleanNationalityString(cand.rawText);
      if (!normOcr) continue;
      const found = nationalities.find(n => n && n.englishName && cleanNationalityString(n.englishName) === normOcr);
      if (found) {
        selectedCandidate = cand;
        matchedNat = found;
        bestScore = 1.0;
        matchMethod = "Exact";
        break;
      }
    }

    if (matchMethod === "None" && nationalityResults.length > 0 && nationalities.length > 0) {
      for (const nat of nationalities) {
        if (!nat || !nat.englishName) continue;
        const normAdmin = cleanNationalityString(nat.englishName);
        if (!normAdmin) continue;

        let maxScoreForThisNat = 0;
        let maxCandForThisNat = null;
        for (const cand of nationalityResults) {
          const normOcr = cleanNationalityString(cand.rawText);
          if (!normOcr) continue;
          const score = getCombinedSimilarity(normOcr, normAdmin);
          if (score > maxScoreForThisNat) {
            maxScoreForThisNat = score;
            maxCandForThisNat = cand;
          }
        }
        if (maxScoreForThisNat > 0) {
          scoresList.push({ nat, maxScore: maxScoreForThisNat, maxCand: maxCandForThisNat });
        }
      }
      scoresList.sort((a, b) => b.maxScore - a.maxScore);

      if (scoresList.length > 0) {
        const top = scoresList[0];
        bestScore = top.maxScore;
        secondBestScore = scoresList.length > 1 ? scoresList[1].maxScore : 0.0;
        if (bestScore >= 0.72) {
          if ((bestScore - secondBestScore) >= 0.08) {
            selectedCandidate = top.maxCand;
            matchedNat = top.nat;
            matchMethod = "Fuzzy";
          } else {
            rejectionReason = `모호한 매칭: 최상위 매칭(${top.nat.englishName}: ${bestScore.toFixed(4)})과 차순위 매칭 간 점수 차가 0.08 미만입니다. (차순위 점수: ${secondBestScore.toFixed(4)})`;
          }
        } else {
          rejectionReason = `낮은 신뢰도: 최고 유사도 점수(${bestScore.toFixed(4)})가 최소 기준치(0.72) 미만입니다.`;
        }
      } else {
        rejectionReason = "매칭할 수 있는 국적 후보 목록이 없습니다.";
      }
    }

    if (matchMethod === "None" && nationalityResults.length > 0 && nationalities.length > 0) {
      let orderedScoresList: any[] = [];
      for (const nat of nationalities) {
        if (!nat || !nat.englishName) continue;
        const normAdmin = cleanNationalityString(nat.englishName);
        if (!normAdmin) continue;

        let maxLcsForThisNat = 0;
        let maxCandForThisNat = null;
        let maxLevForThisNat = 0;

        for (const cand of nationalityResults) {
          const normOcr = cleanNationalityString(cand.rawText);
          if (!normOcr) continue;

          if (normOcr.length >= 5 && normAdmin.length >= 5) {
            if (Math.abs(normOcr.length - normAdmin.length) <= 3) {
              const lcsSim = getLCSSimilarity(normOcr, normAdmin);
              if (lcsSim >= 0.75) {
                const levSim = getLevenshteinSimilarity(normOcr, normAdmin);
                if (levSim >= 0.50) {
                  if (lcsSim > maxLcsForThisNat) {
                    maxLcsForThisNat = lcsSim;
                    maxCandForThisNat = cand;
                    maxLevForThisNat = levSim;
                  }
                }
              }
            }
          }
        }
        if (maxLcsForThisNat > 0) {
          orderedScoresList.push({ nat, maxScore: maxLcsForThisNat, maxCand: maxCandForThisNat, levSim: maxLevForThisNat });
        }
      }
      orderedScoresList.sort((a, b) => b.maxScore - a.maxScore);

      if (orderedScoresList.length > 0) {
        const top = orderedScoresList[0];
        const bScore = top.maxScore;
        const sbScore = orderedScoresList.length > 1 ? orderedScoresList[1].maxScore : 0.0;
        const gap = bScore - sbScore;
        if (gap >= 0.08) {
          selectedCandidate = top.maxCand;
          matchedNat = top.nat;
          bestScore = bScore;
          secondBestScore = sbScore;
          matchMethod = "ordered-character";
          rejectionReason = null;
        } else {
          rejectionReason = `모호한 ordered-character 매칭: 최상위 매칭(${top.nat.englishName}: ${bScore.toFixed(4)})과 차순위 매칭 간 점수 차가 0.08 미만입니다. (차순위 점수: ${sbScore.toFixed(4)})`;
        }
      } else {
        if (!rejectionReason) {
          rejectionReason = "ordered-character 매칭 조건을 만족하는 국적 후보가 없습니다.";
        }
      }
    }

    const nationalityMeta = fieldCropMetadata["nationality"];
    if (nationalityCropError) {
      rejectionReason = nationalityCropError;
    } else if (nationalityMeta && !nationalityMeta.isValid) {
      rejectionReason = nationalityMeta.error || "크롭 이미지 유효성 검사 실패";
    } else if (nationalityResults.length === 0) {
      rejectionReason = "국적명을 감지하지 못했습니다.";
    } else if (!matchedNat && !rejectionReason) {
      rejectionReason = `관리자 설정에 일치하는 영어 국적명(${nationalityResults.map(c => cleanNationalityString(c.rawText)).join(", ")})이 없습니다.`;
    }

    const parsedNationality = matchedNat ? matchedNat.name : "";
    const nationalityConf = selectedCandidate ? selectedCandidate.confidence : 0;
    const rawNationality = selectedCandidate ? selectedCandidate.rawText : "";
    const normalizedOcrNationality = selectedCandidate ? cleanNationalityString(selectedCandidate.rawText) : "";

    let finalLcsSimilarity = 0;
    let finalLevenshteinSimilarity = 0;
    let finalSecondBestGap = bestScore - secondBestScore;

    if (matchedNat && selectedCandidate) {
      const normOcr = cleanNationalityString(selectedCandidate.rawText);
      const normAdmin = cleanNationalityString(matchedNat.englishName);
      finalLcsSimilarity = getLCSSimilarity(normOcr, normAdmin);
      finalLevenshteinSimilarity = getLevenshteinSimilarity(normOcr, normAdmin);
    }

    newDiagnostics.nationality = {
      rawText: rawNationality,
      normalizedEnglishName: normalizedOcrNationality,
      matchedAdminEntry: matchedNat ? `${matchedNat.name} (${matchedNat.englishName || ""}) [ID: ${matchedNat.id}]` : "None",
      exactStoredFormValue: matchedNat ? matchedNat.name : "",
      displayedFormLabel: matchedNat ? (matchedNat.englishName ? `${matchedNat.name}(${matchedNat.englishName})` : matchedNat.name) : "",
      confidence: nationalityConf,
      error: !matchedNat ? (rejectionReason || "미일치") : undefined,
      detectedCode: matchedNat ? matchedNat.name : "",
      matchedValue: matchedNat ? matchedNat.name : "",
      layoutVersion,
      preparedImageSize: `${preparedWidth}x${preparedHeight}`,
      cropCoordinates: nationalityMeta ? { x: nationalityMeta.rect.x, y: nationalityMeta.rect.y } : null,
      cropDimensions: nationalityMeta ? { width: nationalityMeta.rect.width, height: nationalityMeta.rect.height } : null,
      cropPreviewUrl: nationalityMeta ? nationalityMeta.previewUrl : null,
      failureReason: rejectionReason,
      selectedCandidate: selectedCandidate ? selectedCandidate.name : "None",
      selectedCandidateLabel: selectedCandidate ? selectedCandidate.label : "없음",
      matchMethod,
      bestScore,
      secondBestScore,
      secondBestGap: finalSecondBestGap,
      lcsSimilarity: finalLcsSimilarity,
      levenshteinSimilarity: finalLevenshteinSimilarity,
      bestAdminEnglishName: matchedNat ? matchedNat.englishName : (scoresList && scoresList.length > 0 ? scoresList[0].nat.englishName : "None"),
      candidates: nationalityResults.map(c => {
        let candBestNat = "None";
        let candBestScore = 0;
        const cleanCand = cleanNationalityString(c.rawText);
        if (cleanCand) {
          for (const n of nationalities) {
            if (n && n.englishName) {
              const normAdmin = cleanNationalityString(n.englishName);
              if (cleanCand === normAdmin) {
                candBestNat = n.englishName;
                candBestScore = 1.0;
                break;
              }
              const sc = getCombinedSimilarity(cleanCand, normAdmin);
              if (sc > candBestScore) {
                candBestScore = sc;
                candBestNat = n.englishName;
              }
            }
          }
        }
        return {
          name: c.name,
          label: c.label,
          rawText: c.rawText,
          confidence: c.confidence,
          parsedValue: cleanCand,
          previewUrl: c.previewUrl || "",
          bestMatchNat: candBestNat,
          bestMatchScore: candBestScore
        };
      })
    };

    // 5. Status Of Stay Selection
    const validCandidates = statusOfStayResults.filter(c => c.parsedValue !== "");
    let bestCandidate = null;
    let parsedStatusOfStay = "";
    let statusOfStayConf = 0;
    let rawStatusOfStay = "";

    if (validCandidates.length > 0) {
      validCandidates.sort((a, b) => b.confidence - a.confidence);
      bestCandidate = validCandidates[0];
      parsedStatusOfStay = bestCandidate.parsedValue;
      statusOfStayConf = bestCandidate.confidence;
      rawStatusOfStay = bestCandidate.rawText;
    } else if (statusOfStayResults.length > 0) {
      rawStatusOfStay = statusOfStayResults[0].rawText;
      statusOfStayConf = statusOfStayResults[0].confidence;
    }

    let statusOfStayError = "";
    if (statusOfStayCropError) {
      statusOfStayError = statusOfStayCropError;
    } else if (!parsedStatusOfStay) {
      statusOfStayError = "올바른 비자 자격 코드(예: E-9, F-4 등)를 인식하지 못했습니다.";
    }
    newDiagnostics.statusOfStay = {
      rawText: rawStatusOfStay,
      parsedValue: parsedStatusOfStay,
      confidence: statusOfStayConf,
      error: statusOfStayError || undefined,
      canonicalFieldKey: "statusOfStay",
      specializedBranchExecuted: statusOfStayCropError ? "NO" : "YES",
      sourceCropDimensions: `${statusOfStayCropWidth}x${statusOfStayCropHeight}`,
      failureReason: statusOfStayCropError || (parsedStatusOfStay ? null : "모든 후보군에서 유효한 비자 코드를 추출하지 못했습니다."),
      selectedCandidate: bestCandidate ? bestCandidate.name : "None",
      selectedCandidateLabel: bestCandidate ? bestCandidate.label : "없음",
      candidates: statusOfStayResults.map(c => ({
        name: c.name,
        label: c.label,
        rawText: c.rawText,
        confidence: c.confidence,
        parsedValue: c.parsedValue,
        previewUrl: c.previewUrl || ""
      }))
    };

    // 6. Issue Date Selection
    const validIssueDateCandidates = issueDateResults.filter(c => c.isValid);
    let bestIssueDateCandidate = null;
    let parsedIssueDate = "";
    let issueDateConf = 0;
    let rawIssueDate = "";

    if (validIssueDateCandidates.length > 0) {
      bestIssueDateCandidate = validIssueDateCandidates[0];
      parsedIssueDate = bestIssueDateCandidate.parsedValue;
      issueDateConf = bestIssueDateCandidate.confidence;
      rawIssueDate = bestIssueDateCandidate.rawText;
    } else if (issueDateResults.length > 0) {
      let highestConfCandidate = issueDateResults[0];
      for (let i = 1; i < issueDateResults.length; i++) {
        if (issueDateResults[i].confidence > highestConfCandidate.confidence) {
          highestConfCandidate = issueDateResults[i];
        }
      }
      bestIssueDateCandidate = highestConfCandidate;
      rawIssueDate = bestIssueDateCandidate.rawText;
      issueDateConf = bestIssueDateCandidate.confidence;
      parsedIssueDate = "";
    }

    let issueDateError = "";
    if (issueDateCropError) {
      issueDateError = issueDateCropError;
    } else if (!parsedIssueDate) {
      issueDateError = "발급일자 날짜 형식(YYYY-MM-DD)을 인식하지 못했습니다.";
    }
    const issueDateMeta = fieldCropMetadata["issueDate"];
    const issueDateFailureReason = issueDateMeta && !issueDateMeta.isValid ? issueDateMeta.error : (issueDateError || null);

    newDiagnostics.issueDate = {
      rawText: rawIssueDate,
      parsedValue: parsedIssueDate,
      confidence: issueDateConf,
      error: issueDateError || (issueDateMeta && !issueDateMeta.isValid ? issueDateMeta.error : undefined),
      layoutVersion,
      preparedImageSize: `${preparedWidth}x${preparedHeight}`,
      cropCoordinates: issueDateMeta ? { x: issueDateMeta.rect.x, y: issueDateMeta.rect.y } : null,
      cropDimensions: issueDateMeta ? { width: issueDateMeta.rect.width, height: issueDateMeta.rect.height } : null,
      cropPreviewUrl: issueDateMeta ? issueDateMeta.previewUrl : null,
      paddedCropCoordinates: robustOcrRes?.diagnostics?.paddedCropCoordinates || null,
      paddedCropDimensions: robustOcrRes?.diagnostics?.paddedCropDimensions || null,
      tightCropCoordinates: robustOcrRes?.diagnostics?.tightCropCoordinates || null,
      tightCropDimensions: robustOcrRes?.diagnostics?.tightCropDimensions || null,
      tightCropPreviewUrl: robustOcrRes?.diagnostics?.tightCropPreviewUrl || "",
      tightOriginalColorUrl: robustOcrRes?.diagnostics?.tightOriginalColorUrl || "",
      darkNeutralInkMaskUrl: robustOcrRes?.diagnostics?.darkNeutralInkMaskUrl || "",
      failureReason: robustOcrRes?.diagnostics?.failureReason || issueDateFailureReason,
      selectedCandidate: robustOcrRes?.bestCandidateName || (bestIssueDateCandidate ? bestIssueDateCandidate.name : "None"),
      selectedCandidateLabel: robustOcrRes?.bestCandidateLabel || (bestIssueDateCandidate ? bestIssueDateCandidate.label : "없음"),
      savedAnchorRegion: robustOcrRes?.diagnostics?.savedAnchorRegion || null,
      expandedSearchRegion: robustOcrRes?.diagnostics?.expandedSearchRegion || null,
      detectedTextLines: robustOcrRes?.diagnostics?.detectedTextLines || [],
      wholeLineCandidates: robustOcrRes?.diagnostics?.wholeLineCandidates || [],
      segmentedCharacterBoxes: robustOcrRes?.diagnostics?.segmentedCharacterBoxes || [],
      eachDigitOcrResult: robustOcrRes?.diagnostics?.eachDigitOcrResult || [],
      assembled8DigitValue: robustOcrRes?.diagnostics?.assembled8DigitValue || "",
      savedAnchorPixels: robustOcrRes?.diagnostics?.savedAnchorPixels || null,
      savedAnchorPercentages: robustOcrRes?.diagnostics?.savedAnchorPercentages || null,
      expandedSearchPixels: robustOcrRes?.diagnostics?.expandedSearchPixels || null,
      expandedSearchPercentages: robustOcrRes?.diagnostics?.expandedSearchPercentages || null,
      preparedImageDimensions: robustOcrRes?.diagnostics?.preparedImageDimensions || null,
      coordinateSourceFormat: robustOcrRes?.diagnostics?.coordinateSourceFormat || undefined,
      invalidRegionRejectionReason: robustOcrRes?.diagnostics?.invalidRegionRejectionReason || null,
      candidates: issueDateResults.map(c => ({
        name: c.name,
        label: c.label,
        rawText: c.rawText,
        confidence: c.confidence,
        parsedValue: c.parsedValue,
        previewUrl: c.previewUrl || ""
      }))
    };

    const parsedOcrResult = {
      parsedFullName,
      parsedRegNum,
      parsedGender,
      parsedNationality,
      parsedStatusOfStay,
      parsedIssueDate
    };

    return {
      newDiagnostics,
      parsedOcrResult,
      rawOcrMap
    };

  } finally {
    try {
      await session.terminate();
    } catch (e) {}
  }
}
