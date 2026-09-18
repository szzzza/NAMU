import React, { useState, useRef, useEffect } from "react";
import { X, Upload, FileText, CheckCircle2, AlertCircle, Loader2, ArrowLeft, RotateCw, RotateCcw, Sparkles, Save, ChevronDown } from "lucide-react";
import { motion } from "motion/react";
import { createPortal } from "react-dom";
import { processAlienCardOcr, processAlienCardBackOcr } from "../../services/ocr/alienCardOcrService";
import { correctResidenceCardPerspective, normalizeResidenceCardDimensions, applyManualPerspectiveCorrection } from "../../services/ocr/residenceCardPerspectiveCorrection";
import * as pdfjsLib from "pdfjs-dist";
import { OcrSession } from "../../services/ocr/ocrWorkerService";
import { cropResidenceCardFields } from "../../services/ocr/residenceCardFieldCropper";
import { loadOpenCv } from "../../services/ocr/opencvLoader";
import { runRobustIssueDateOcr } from "../../services/ocr/robustIssueDateOcr";
import { runResidenceCardFrontOcr } from "../../services/ocr/residenceCardOcrPipeline";

import { getResidenceRegions, ResidenceLayoutVersion } from "../../config/residenceCardOcrRegions";
import { useData } from "../../contexts/DataContext";

const REGION_LABELS: Record<string, string> = {
  alienRegistrationNumber: "외국인등록번호",
  fullName: "성명",
  nationality: "국적",
  gender: "성별",
  statusOfStay: "체류자격",
  issueDate: "발급일자",
  stayPeriodTable: "체류기간",
  addressHistoryTable: "체류지",
};

function normalizeStringArray(items: any): string[] {
  if (!items) return [];
  if (typeof items === "string") {
    return items.split("\n").map((s) => s.trim()).filter(Boolean);
  }
  if (!Array.isArray(items)) {
    if (typeof items === "object") {
      items = [items];
    } else {
      return [String(items)];
    }
  }
  return items
    .map((item) => {
      if (item === null || item === undefined) return "";
      if (typeof item === "string") return item.trim();
      if (typeof item === "object") {
        if ("permissionDate" in item || "stayExpiryDate" in item || "stayEndDate" in item) {
          const parts = [];
          if (item.permissionDate) parts.push(item.permissionDate);
          if (item.stayExpiryDate || item.stayEndDate) parts.push(item.stayExpiryDate || item.stayEndDate);
          if (item.signature) parts.push(`(${item.signature})`);
          if (parts.length > 0) return parts.join(" ~ ");
        }
        if ("reportDate" in item || "address" in item) {
          const parts = [];
          if (item.reportDate) parts.push(item.reportDate);
          if (item.address) parts.push(item.address);
          if (item.signature) parts.push(`(${item.signature})`);
          if (parts.length > 0) return parts.join(" ");
        }
        const vals = Object.values(item)
          .filter((v) => v !== null && v !== undefined && typeof v !== "object")
          .map(String);
        return vals.join(" ");
      }
      return String(item);
    })
    .filter(Boolean);
}

function extractDateFromString(str: string): string {
  if (!str) return "";
  const matchSeparated = str.match(/(\d{4})[.\-\s]+(\d{1,2})[.\-\s]+(\d{1,2})/);
  if (matchSeparated) {
    const y = matchSeparated[1];
    const m = matchSeparated[2].padStart(2, "0");
    const d = matchSeparated[3].padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  const match8Digits = str.match(/(\d{4})(\d{2})(\d{2})/);
  if (match8Digits) {
    return `${match8Digits[1]}-${match8Digits[2]}-${match8Digits[3]}`;
  }
  return "";
}

function parseStayPeriodStart(row: string | undefined): string {
  if (!row) return "";
  const parts = row.split("~");
  return extractDateFromString(parts[0]);
}

function parseStayPeriodEnd(row: string | undefined): string {
  if (!row) return "";
  const parts = row.split("~");
  const rightPart = parts[1] || parts[0];
  return extractDateFromString(rightPart);
}

function extractAddressFromRow(row: string): string {
  if (!row) return "";
  let clean = row.trim();
  clean = clean.replace(/^\d{4}[.\-\s]+[0-1]?\d[.\-\s]+[0-3]?\d[.\-\s]*(?:~[.\-\s]*(?:\d{4}[.\-\s]+[0-1]?\d[.\-\s]+[0-3]?\d[.\-\s]*)?)?/, "");
  clean = clean.replace(/\s*\([^)]+\)\s*$/, "");
  return clean.trim();
}


// Set PDFJS worker matching the installed major version for stability
// @ts-ignore
import pdfWorker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker;

export type ArcStatus = 
  | 'idle' 
  | 'selected' 
  | 'uploading' 
  | 'saved' 
  | 'upload_failed' 
  | 'recognizing' 
  | 'recognition_success' 
  | 'recognition_partial' 
  | 'recognition_failed' 
  | 'recognition_skipped'
  | 'not_started'
  | 'preparing'
  | 'success'
  | 'partial'
  | 'failed'
  | 'skipped';

export interface OcrReviewFields {
  customerName: string;
  customerNameKor?: string;
  customerBirthDate: string;
  nationality: string;
  registrationNumber: string;
  gender: string;
  visaType: string;
  issueDate: string;
  stayStartDate: string;
  stayEndDate: string;
  customerAddress: string;
  stayPeriodTable: string[];
  addressHistoryTable: string[];
}

// Helper to compare English name with/without spaces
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

// Helper to render a specific page of a PDF file to an image Blob
export async function renderPdfPageToBlob(
  file: File,
  pageNum: number
): Promise<{ blob: Blob; width: number; height: number }> {
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
  const pdf = await loadingTask.promise;
  const page = await pdf.getPage(pageNum);
  
  const baseViewport = page.getViewport({ scale: 1.0 });
  let scale = 1.5;
  const maxDim = Math.max(baseViewport.width, baseViewport.height);
  if (maxDim * scale > 2400) {
    scale = 2400 / maxDim;
  }
  if (scale < 1.0) {
    scale = 1.0;
  }

  const viewport = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("Could not get canvas context");
  }

  const renderContext = {
    canvasContext: context,
    viewport: viewport,
  };

  await page.render(renderContext as any).promise;

  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((b) => resolve(b), "image/png");
  });

  if (!blob) {
    throw new Error("Failed to convert canvas to blob");
  }

  return { blob, width: viewport.width, height: viewport.height };
}

export interface ResidenceCardUploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (
    cardType: "alien_registration_card_blue" | "overseas_korean_resident_card_yellow" | "permanent_resident_card_green",
    frontFile: File | null,
    backFile: File | null,
    performOcr: boolean,
    reviewedFields?: OcrReviewFields | null
  ) => Promise<boolean>;
  frontStatus: ArcStatus;
  backStatus: ArcStatus;
  setFrontStatus: (status: ArcStatus) => void;
  setBackStatus: (status: ArcStatus) => void;
  existingValues?: {
    customerName?: string;
    customerBirthDate?: string;
    nationality?: string;
    registrationNumber?: string;
    gender?: string;
    visaType?: string;
    issueDate?: string;
    stayEndDate?: string;
    stayPeriodTable?: string[];
    addressHistoryTable?: string[];
  };
}

async function blobToImage(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => reject(new Error("Failed to load image"));
    img.src = url;
  });
}

export async function detectAndCropCard(blob: Blob, isBackSide: boolean = false): Promise<{ blob: Blob; isCropped: boolean }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");
      if (!ctx) return reject(new Error("No 2d context"));
      canvas.width = img.width;
      canvas.height = img.height;
      ctx.drawImage(img, 0, 0);

      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const data = imageData.data;
      const width = canvas.width;
      const height = canvas.height;

      // Estimate background from 4 corners
      const bgColors: {r: number, g: number, b: number}[] = [];
      const corners = [
        0,
        (width - 1) * 4,
        ((height - 1) * width) * 4,
        ((height - 1) * width + width - 1) * 4
      ];
      for (const c of corners) {
        if (data[c + 3] > 50) {
          bgColors.push({ r: data[c], g: data[c+1], b: data[c+2] });
        }
      }

      const threshold = 35;
      const rowProj = new Int32Array(height);
      const colProj = new Int32Array(width);

      for (let y = 0; y < height; y += 4) {
        for (let x = 0; x < width; x += 4) {
          const i = (y * width + x) * 4;
          const r = data[i], g = data[i+1], b = data[i+2], a = data[i+3];
          
          if (a < 50) continue;
          if (r > 240 && g > 240 && b > 240) continue;

          let isBg = false;
          for (const bg of bgColors) {
            if (Math.abs(r - bg.r) < threshold && Math.abs(g - bg.g) < threshold && Math.abs(b - bg.b) < threshold) {
              isBg = true;
              break;
            }
          }
          if (isBg) continue;

          rowProj[y]++;
          colProj[x]++;
        }
      }

      const rowThresh = Math.max(2, (width / 4) * 0.05);
      const colThresh = Math.max(2, (height / 4) * 0.05);

      let minX = width, maxX = 0, minY = height, maxY = 0;

      for (let y = 0; y < height; y++) {
        if (rowProj[y] > rowThresh) {
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
      for (let x = 0; x < width; x++) {
        if (colProj[x] > colThresh) {
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
        }
      }

      if (maxX > 0) maxX = Math.min(width, maxX + 3);
      if (maxY > 0) maxY = Math.min(height, maxY + 3);

      let isCropped = true;
      let cropW = maxX - minX;
      let cropH = maxY - minY;

      const longSide = Math.max(cropW, cropH);
      const shortSide = Math.min(cropW, cropH);
      const ratio = longSide / shortSide;
      
      const areaRatio = (cropW * cropH) / (width * height);
      
      if (
        minX >= maxX || minY >= maxY || 
        shortSide < 100 || 
        ratio < 1.30 || ratio > 1.90 ||
        areaRatio < 0.05
      ) {
        isCropped = false;
      }

      let shouldRotate = false;
      let rotateAngle = Math.PI / 2;
      if (isCropped) {
         if (isBackSide) {
            if (cropW > cropH) {
               shouldRotate = true;
               rotateAngle = -Math.PI / 2;
            }
         } else {
            if (cropH > cropW) {
               shouldRotate = true;
               rotateAngle = Math.PI / 2;
            }
         }
         
         const margin = Math.max(10, Math.floor(longSide * 0.02));
         minX = Math.max(0, minX - margin);
         minY = Math.max(0, minY - margin);
         maxX = Math.min(width, maxX + margin);
         maxY = Math.min(height, maxY + margin);
         cropW = maxX - minX;
         cropH = maxY - minY;
      }

      if (!isCropped) {
        return resolve({ blob, isCropped: false });
      }

      const cropCanvas = document.createElement("canvas");
      const cropCtx = cropCanvas.getContext("2d")!;

      if (shouldRotate) {
        cropCanvas.width = cropH;
        cropCanvas.height = cropW;
        cropCtx.translate(cropH / 2, cropW / 2);
        cropCtx.rotate(rotateAngle);
        cropCtx.drawImage(canvas, minX, minY, cropW, cropH, -cropW / 2, -cropH / 2, cropW, cropH);
      } else {
        cropCanvas.width = cropW;
        cropCanvas.height = cropH;
        cropCtx.drawImage(canvas, minX, minY, cropW, cropH, 0, 0, cropW, cropH);
      }

      cropCanvas.toBlob((b) => {
        if (b) resolve({ blob: b, isCropped });
        else reject(new Error("Failed to create blob from crop"));
      }, "image/jpeg", 0.95);
    };
    img.onerror = () => reject(new Error("Failed to load image"));
    img.src = url;
  });
}

async function composeA4(frontBlob: Blob | null, backBlob: Blob | null): Promise<File> {
  const A4_WIDTH = 1240;
  const A4_HEIGHT = 1754;
  const a4Canvas = document.createElement("canvas");
  a4Canvas.width = A4_WIDTH;
  a4Canvas.height = A4_HEIGHT;
  const ctx = a4Canvas.getContext("2d")!;
  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, A4_WIDTH, A4_HEIGHT);

  const drawCentered = (img: HTMLImageElement, targetY: number, targetWidth: number, targetHeight: number) => {
    const scale = Math.min(targetWidth / img.width, targetHeight / img.height);
    const w = img.width * scale;
    const h = img.height * scale;
    const x = (A4_WIDTH - w) / 2;
    const y = targetY - (h / 2);
    ctx.drawImage(img, x, y, w, h);
  };

  const SLOT_HEIGHT = A4_HEIGHT / 2;
  const MAX_CROP_WIDTH = A4_WIDTH * 0.8;
  const MAX_CROP_HEIGHT = SLOT_HEIGHT * 0.8;

  if (frontBlob && backBlob) {
    const [frontImg, backImg] = await Promise.all([
      blobToImage(frontBlob),
      blobToImage(backBlob)
    ]);
    drawCentered(frontImg, SLOT_HEIGHT / 2, MAX_CROP_WIDTH, MAX_CROP_HEIGHT);
    drawCentered(backImg, SLOT_HEIGHT + SLOT_HEIGHT / 2, MAX_CROP_WIDTH, MAX_CROP_HEIGHT);
  } else if (frontBlob) {
    const frontImg = await blobToImage(frontBlob);
    drawCentered(frontImg, A4_HEIGHT / 2, MAX_CROP_WIDTH, MAX_CROP_HEIGHT * 1.5);
  } else if (backBlob) {
    const backImg = await blobToImage(backBlob);
    drawCentered(backImg, A4_HEIGHT / 2, MAX_CROP_WIDTH, MAX_CROP_HEIGHT * 1.5);
  } else {
    throw new Error("No files to compose");
  }

  return new Promise((resolve, reject) => {
    a4Canvas.toBlob((blob) => {
      if (blob) {
        resolve(new File([blob], "residence-card-composition.jpg", { type: "image/jpeg" }));
      } else {
        reject(new Error("Failed to create A4 composition"));
      }
    }, "image/jpeg", 0.92);
  });
}

export function ResidenceCardUploadModal({
  isOpen,
  onClose,
  onSave,
  frontStatus,
  backStatus,
  setFrontStatus,
  setBackStatus,
  existingValues
}: ResidenceCardUploadModalProps) {
  const { nationalities } = useData();
  const [step, setStep] = useState<"selection" | "review">("selection");
  const [cardType, setCardType] = useState<"alien_registration_card_blue" | "overseas_korean_resident_card_yellow" | "permanent_resident_card_green">("alien_registration_card_blue");
  const [layoutVersion, setLayoutVersion] = useState<ResidenceLayoutVersion>("modern");
  const userExplicitlySelectedLegacyRef = useRef<boolean>(false);
  
  const [frontFile, setFrontFile] = useState<File | null>(null);
  const [backFile, setBackFile] = useState<File | null>(null);
  
  const [frontPreview, setFrontPreview] = useState<string | null>(null);
  const [backPreview, setBackPreview] = useState<string | null>(null);
  
  const [frontCropStatus, setFrontCropStatus] = useState<"idle" | "loading" | "success" | "fallback" | "failed">("idle");
  const [backCropStatus, setBackCropStatus] = useState<"idle" | "loading" | "success" | "fallback" | "failed">("idle");

  const [frontOriginalBlob, setFrontOriginalBlob] = useState<Blob | null>(null);
  const [backOriginalBlob, setBackOriginalBlob] = useState<Blob | null>(null);
  const [frontOriginalBaseName, setFrontOriginalBaseName] = useState<string>("");
  const [backOriginalBaseName, setBackOriginalBaseName] = useState<string>("");

  const [manualCorrectionState, setManualCorrectionState] = useState<{
    side: "front" | "back";
    originalBlob: Blob;
    originalUrl: string;
    baseName: string;
  } | null>(null);

  const [manualCorners, setManualCorners] = useState<{ x: number; y: number }[]>([
    { x: 0.1, y: 0.1 },
    { x: 0.9, y: 0.1 },
    { x: 0.9, y: 0.9 },
    { x: 0.1, y: 0.9 }
  ]);
  const [imageDisplaySize, setImageDisplaySize] = useState<{ width: number; height: number }>({ width: 0, height: 0 });
  const containerRef = useRef<HTMLDivElement>(null);
  const [activeCornerIdx, setActiveCornerIdx] = useState<number | null>(null);
  const dragStartRef = useRef<{ x: number; y: number; time: number } | null>(null);

  const frontInputRef = useRef<HTMLInputElement>(null);
  const backInputRef = useRef<HTMLInputElement>(null);
  const previousActiveElementRef = useRef<HTMLElement | null>(null);
  
  const [frontRotation, setFrontRotation] = useState<number>(270);
  const [backRotation, setBackRotation] = useState<number>(270);
  
  const [zoomedImage, setZoomedImage] = useState<{ url: string; side: "front" | "back"; rotation?: number } | null>(null);
  const [showOcrOverlay, setShowOcrOverlay] = useState<boolean>(false);
  
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [hasSaved, setHasSaved] = useState(false);

  // Local OCR progress state
  const [ocrStepText, setOcrStepText] = useState<string>("");
  const [ocrProgressVal, setOcrProgressVal] = useState<number>(0);
  const [isLocalOcrRunning, setIsLocalOcrRunning] = useState<boolean>(false);

  // Editable fields in review step
  const [reviewedFields, setReviewedFields] = useState<OcrReviewFields>({
    customerName: "",
    customerBirthDate: "",
    nationality: "",
    registrationNumber: "",
    gender: "",
    visaType: "",
    issueDate: "",
    stayStartDate: "",
    stayEndDate: "",
    customerAddress: "",
    stayPeriodTable: [],
    addressHistoryTable: [],
  });
  const [userEditedKeys, setUserEditedKeys] = useState<Record<string, boolean>>({});
  const [ocrDiagnostics, setOcrDiagnostics] = useState<Record<string, {
    rawText: string;
    parsedValue: string;
    confidence: number;
    error?: string;
    canonicalFieldKey?: string;
    specializedBranchExecuted?: string;
    sourceCropDimensions?: string;
    failureReason?: string | null;
    selectedCandidate?: string | null;
    selectedCandidateLabel?: string;
    detectedCode?: string;
    matchedValue?: string | null;
    layoutVersion?: string;
    preparedImageSize?: string;
    tightCropCoordinates?: { x: number; y: number } | null;
    tightCropDimensions?: { width: number; height: number } | null;
    tightCropPreviewUrl?: string | null;
    tightOriginalColorUrl?: string | null;
    darkNeutralInkMaskUrl?: string | null;
    cropCoordinates?: { x: number; y: number } | null;
    cropDimensions?: { width: number; height: number } | null;
    cropPreviewUrl?: string | null;
    paddedCropCoordinates?: { x: number; y: number } | null;
    paddedCropDimensions?: { width: number; height: number } | null;
    normalizedEnglishName?: string;
    matchedAdminEntry?: string;
    exactStoredFormValue?: string;
    displayedFormLabel?: string;
    matchMethod?: string;
    bestScore?: number;
    secondBestScore?: number;
    secondBestGap?: number;
    lcsSimilarity?: number;
    levenshteinSimilarity?: number;
    bestAdminEnglishName?: string;
    candidates?: {
      name: string;
      label: string;
      rawText: string;
      confidence: number;
      parsedValue: string;
      previewUrl?: string;
      error?: string;
      bestMatchNat?: string;
      bestMatchScore?: number;
    }[];
    savedAnchorRegion?: { x: number; y: number; width: number; height: number } | null;
    expandedSearchRegion?: { x: number; y: number; width: number; height: number } | null;
    detectedTextLines?: { x: number; y: number; width: number; height: number }[];
    wholeLineCandidates?: any[];
    segmentedCharacterBoxes?: { x: number; y: number; width: number; height: number }[];
    eachDigitOcrResult?: any[];
    assembled8DigitValue?: string;
    savedAnchorPixels?: { x: number; y: number; width: number; height: number } | null;
    savedAnchorPercentages?: { x: number; y: number; width: number; height: number } | null;
    expandedSearchPixels?: { x: number; y: number; width: number; height: number } | null;
    expandedSearchPercentages?: { x: number; y: number; width: number; height: number } | null;
    preparedImageDimensions?: { width: number; height: number } | null;
    coordinateSourceFormat?: "pixel" | "normalized";
    invalidRegionRejectionReason?: string | null;
    engineVersion?: string;
    stage1Executed?: boolean;
    stage1CropRect?: { x: number; y: number; width: number; height: number } | null;
    stage1RawCandidates?: any[];
    stage1ParsedCandidates?: string[];
    stage1SelectedCandidate?: string;
    stage1ReturnedEarly?: boolean;
    stage2Executed?: boolean;
    finalSelectedStage?: string;
    finalDate?: string;
  }>>({});
  const [isDiagnosticsExpanded, setIsDiagnosticsExpanded] = useState<boolean>(false);
  const [showConfirmClose, setShowConfirmClose] = useState<boolean>(false);
  const currentOcrSessionRef = useRef<number>(0);
  const statusOfStayPreviewUrlsRef = useRef<string[]>([]);
  const fieldPreviewUrlsRef = useRef<string[]>([]);

  const cleanupStatusOfStayPreviewUrls = () => {
    if (statusOfStayPreviewUrlsRef.current.length > 0) {
      statusOfStayPreviewUrlsRef.current.forEach((url) => {
        try {
          URL.revokeObjectURL(url);
        } catch (e) {
          console.error("Failed to revoke URL:", e);
        }
      });
      statusOfStayPreviewUrlsRef.current = [];
    }
  };

  const cleanupFieldPreviewUrls = () => {
    if (fieldPreviewUrlsRef.current.length > 0) {
      fieldPreviewUrlsRef.current.forEach((url) => {
        try {
          URL.revokeObjectURL(url);
        } catch (e) {
          console.error("Failed to revoke URL:", e);
        }
      });
      fieldPreviewUrlsRef.current = [];
    }
  };

  useEffect(() => {
    return () => {
      cleanupStatusOfStayPreviewUrls();
      cleanupFieldPreviewUrls();
    };
  }, []);

  // PDF processing states
  const [frontPdfPage, setFrontPdfPage] = useState<number>(1);
  const [backPdfPage, setBackPdfPage] = useState<number>(1);
  const [frontPdfPageCount, setFrontPdfPageCount] = useState<number>(0);
  const [backPdfPageCount, setBackPdfPageCount] = useState<number>(0);
  const [frontPdfLoading, setFrontPdfLoading] = useState<boolean>(false);
  const [backPdfLoading, setBackPdfLoading] = useState<boolean>(false);
  const [frontPdfError, setFrontPdfError] = useState<string | null>(null);
  const [backPdfError, setBackPdfError] = useState<string | null>(null);

  // Prepared image files (used only for local preview and OCR)
  const [frontPreparedFile, setFrontPreparedFile] = useState<File | null>(null);
  const [backPreparedFile, setBackPreparedFile] = useState<File | null>(null);

  // Track explicit states: preparing, ready, recognizing, success, error
  const [prepOcrState, setPrepOcrState] = useState<'idle' | 'preparing' | 'ready' | 'recognizing' | 'success' | 'error'>('idle');
  const [prepOcrError, setPrepOcrError] = useState<string | null>(null);

  // References to keep track of the active file-preparation promises
  const frontPrepPromiseRef = useRef<Promise<File | null> | null>(null);
  const backPrepPromiseRef = useRef<Promise<File | null> | null>(null);

  // Load front PDF page count
  useEffect(() => {
    if (!frontFile) {
      setFrontPdfPageCount(0);
      setFrontPdfPage(1);
      setFrontPdfError(null);
      setFrontPdfLoading(false);
      return;
    }

    if (frontFile.type === "application/pdf" || frontFile.name.toLowerCase().endsWith(".pdf")) {
      let active = true;
      setFrontPdfLoading(true);
      setFrontPdfError(null);

      const loadPdfMeta = async () => {
        try {
          const arrayBuffer = await frontFile.arrayBuffer();
          if (!active) return;
          const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
          const pdf = await loadingTask.promise;
          if (!active) return;
          setFrontPdfPageCount(pdf.numPages);
          setFrontPdfPage(1);
        } catch (err) {
          console.error("Failed to load front PDF metadata:", err);
          if (active) {
            setFrontPdfError("PDF 페이지를 불러오지 못했습니다.");
          }
        } finally {
          if (active) {
            setFrontPdfLoading(false);
          }
        }
      };

      loadPdfMeta();
      return () => {
        active = false;
      };
    } else {
      setFrontPdfPageCount(0);
      setFrontPdfPage(1);
      setFrontPdfError(null);
      setFrontPdfLoading(false);
    }
  }, [frontFile]);

  // Load back PDF page count
  useEffect(() => {
    if (!backFile) {
      setBackPdfPageCount(0);
      setBackPdfPage(1);
      setBackPdfError(null);
      setBackPdfLoading(false);
      return;
    }

    if (backFile.type === "application/pdf" || backFile.name.toLowerCase().endsWith(".pdf")) {
      let active = true;
      setBackPdfLoading(true);
      setBackPdfError(null);

      const loadPdfMeta = async () => {
        try {
          const arrayBuffer = await backFile.arrayBuffer();
          if (!active) return;
          const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
          const pdf = await loadingTask.promise;
          if (!active) return;
          setBackPdfPageCount(pdf.numPages);
          setBackPdfPage(1);
        } catch (err) {
          console.error("Failed to load back PDF metadata:", err);
          if (active) {
            setBackPdfError("PDF 페이지를 불러오지 못했습니다.");
          }
        } finally {
          if (active) {
            setBackPdfLoading(false);
          }
        }
      };

      loadPdfMeta();
      return () => {
        active = false;
      };
    } else {
      setBackPdfPageCount(0);
      setBackPdfPage(1);
      setBackPdfError(null);
      setBackPdfLoading(false);
    }
  }, [backFile]);

  // Handle front file preview and prepared image representation
  const prepareFrontFile = async (file: File, page: number): Promise<File | null> => {
    setFrontCropStatus("loading");
    setFrontPdfError(null);
    if (frontPreview) {
      try { URL.revokeObjectURL(frontPreview); } catch (e) {}
    }

    const processFileBlob = async (blob: Blob, baseName: string): Promise<File | null> => {
      setFrontOriginalBlob(blob);
      setFrontOriginalBaseName(baseName);
      try {
        const perspectiveResult = await correctResidenceCardPerspective(blob);

        let finalBlob = blob;
        let isCropped = false;
        let isFallback = false;

        if (perspectiveResult.status === 'corrected' && perspectiveResult.rectifiedBlob) {
          finalBlob = perspectiveResult.rectifiedBlob;
          isCropped = true;
        } else {
          isFallback = true;
          const detectResult = await detectAndCropCard(blob);
          finalBlob = detectResult.blob;
          isCropped = detectResult.isCropped;
        }

        if (!isCropped) {
          // If automatic perspective correction and edge detection fail,
          // safely fall back to the original image blob instead of throwing an error.
          finalBlob = blob;
          isFallback = true;
        }

        try {
          finalBlob = await normalizeResidenceCardDimensions(finalBlob, "front");
        } catch (e) {
          console.warn("Dimension normalization skipped, using raw blob:", e);
        }

        const createdUrl = URL.createObjectURL(finalBlob);
        setFrontPreview(createdUrl);
        const prepared = new File([finalBlob], `${baseName}_prepared.png`, { type: "image/png" });
        setFrontPreparedFile(prepared);
        setFrontCropStatus(isFallback ? "fallback" : "success");
        setFrontPdfError(null);
        return prepared;
      } catch (err: any) {
        console.error("Failed to process front image:", err);
        setFrontCropStatus("failed");
        setFrontPdfError(err?.message || "등록증 영역 인식 실패");
        setFrontPreview(null);
        setFrontPreparedFile(null);
        throw err;
      } finally {
        setFrontPdfLoading(false);
      }
    };

    if (file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")) {
      setFrontPdfLoading(true);
      try {
        const { blob } = await renderPdfPageToBlob(file, page);
        return await processFileBlob(blob, `front_page_${page}`);
      } catch (err: any) {
        console.error("Failed to render front PDF page:", err);
        setFrontPdfError("PDF 페이지를 불러오지 못했습니다.");
        setFrontPreview(null);
        setFrontPreparedFile(null);
        setFrontPdfLoading(false);
        setFrontCropStatus("failed");
        throw err;
      }
    } else {
      return await processFileBlob(file, file.name.replace(/\.[^/.]+$/, ""));
    }
  };

  // Handle back file preview and prepared image representation
  const prepareBackFile = async (file: File, page: number): Promise<File | null> => {
    setBackCropStatus("loading");
    setBackPdfError(null);
    if (backPreview) {
      try { URL.revokeObjectURL(backPreview); } catch (e) {}
    }

    const processFileBlob = async (blob: Blob, baseName: string): Promise<File | null> => {
      setBackOriginalBlob(blob);
      setBackOriginalBaseName(baseName);
      try {
        const perspectiveResult = await correctResidenceCardPerspective(blob);

        let finalBlob = blob;
        let isCropped = false;
        let isFallback = false;

        if (perspectiveResult.status === 'corrected' && perspectiveResult.rectifiedBlob) {
          finalBlob = perspectiveResult.rectifiedBlob;
          isCropped = true;
        } else {
          isFallback = true;
          const detectResult = await detectAndCropCard(blob, true);
          finalBlob = detectResult.blob;
          isCropped = detectResult.isCropped;
        }

        if (!isCropped) {
          // If automatic perspective correction and edge detection fail,
          // safely fall back to the original image blob instead of throwing an error.
          finalBlob = blob;
          isFallback = true;
        }

        try {
          finalBlob = await normalizeResidenceCardDimensions(finalBlob, "back");
        } catch (e) {
          console.warn("Dimension normalization skipped, using raw blob:", e);
        }

        const createdUrl = URL.createObjectURL(finalBlob);
        setBackPreview(createdUrl);
        const prepared = new File([finalBlob], `${baseName}_prepared.png`, { type: "image/png" });
        setBackPreparedFile(prepared);
        setBackCropStatus(isFallback ? "fallback" : "success");
        setBackPdfError(null);
        return prepared;
      } catch (err: any) {
        console.error("Failed to process back image:", err);
        setBackCropStatus("failed");
        setBackPdfError(err?.message || "등록증 영역 인식 실패");
        setBackPreview(null);
        setBackPreparedFile(null);
        throw err;
      } finally {
        setBackPdfLoading(false);
      }
    };

    if (file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")) {
      setBackPdfLoading(true);
      try {
        const { blob } = await renderPdfPageToBlob(file, page);
        return await processFileBlob(blob, `back_page_${page}`);
      } catch (err: any) {
        console.error("Failed to render back PDF page:", err);
        setBackPdfError("PDF 페이지를 불러오지 못했습니다.");
        setBackPreview(null);
        setBackPreparedFile(null);
        setBackPdfLoading(false);
        setBackCropStatus("failed");
        throw err;
      }
    } else {
      return await processFileBlob(file, file.name.replace(/\.[^/.]+$/, ""));
    }
  };

  useEffect(() => {
    if (!frontFile) {
      setFrontPreview(null);
      setFrontPreparedFile(null);
      setFrontCropStatus("idle");
      frontPrepPromiseRef.current = null;
      return;
    }

    const promise = prepareFrontFile(frontFile, frontPdfPage);
    frontPrepPromiseRef.current = promise;
    promise.catch(() => {});

    return () => {
      frontPrepPromiseRef.current = null;
    };
  }, [frontFile, frontPdfPage]);

  useEffect(() => {
    if (!backFile) {
      setBackPreview(null);
      setBackPreparedFile(null);
      setBackCropStatus("idle");
      backPrepPromiseRef.current = null;
      return;
    }

    const promise = prepareBackFile(backFile, backPdfPage);
    backPrepPromiseRef.current = promise;
    promise.catch(() => {});

    return () => {
      backPrepPromiseRef.current = null;
    };
  }, [backFile, backPdfPage]);

  // Synchronize overall preparation and OCR state
  useEffect(() => {
    if (!frontFile && !backFile) {
      setPrepOcrState("idle");
      setPrepOcrError(null);
      return;
    }

    const hasFront = !!frontFile;
    const hasBack = !!backFile;

    const frontDone = !hasFront || !!frontPreparedFile;
    const backDone = !hasBack || !!backPreparedFile;

    if (frontDone && backDone) {
      setPrepOcrState(prev => (prev === "preparing" || prev === "idle" || prev === "error") ? "ready" : prev);
    } else {
      const frontFailed = hasFront && frontCropStatus === "failed";
      const backFailed = hasBack && backCropStatus === "failed";

      const frontLoading = hasFront && !frontPreparedFile && frontCropStatus === "loading";
      const backLoading = hasBack && !backPreparedFile && backCropStatus === "loading";

      if (frontFailed || backFailed) {
        setPrepOcrState("error");
      } else if (frontLoading || backLoading) {
        setPrepOcrState("preparing");
      }
    }
  }, [frontFile, backFile, frontPreparedFile, backPreparedFile, frontCropStatus, backCropStatus]);

  useEffect(() => {
    if (isOpen) {
      setStep("selection");
      setCardType("alien_registration_card_blue");
      setLayoutVersion("modern");
      userExplicitlySelectedLegacyRef.current = false;
      setFrontFile(null);
      setBackFile(null);
      setFrontStatus("idle");
      setBackStatus("idle");
      setHasSaved(false);
      setUserEditedKeys({});
      setShowConfirmClose(false);
      currentOcrSessionRef.current = 0;
      setFrontOriginalBlob(null);
      setBackOriginalBlob(null);
      setFrontOriginalBaseName("");
      setBackOriginalBaseName("");
      setManualCorrectionState(null);
      setReviewedFields({
        customerName: "",
        customerBirthDate: "",
        nationality: "",
        registrationNumber: "",
        gender: "",
        visaType: "",
        issueDate: "",
        stayStartDate: "",
        stayEndDate: "",
        customerAddress: "",
        stayPeriodTable: [],
        addressHistoryTable: [],
      });
      setFrontPdfPage(1);
      setBackPdfPage(1);
      setFrontPdfPageCount(0);
      setBackPdfPageCount(0);
      setFrontPdfError(null);
      setBackPdfError(null);
      setFrontPdfLoading(false);
      setBackPdfLoading(false);
      previousActiveElementRef.current = document.activeElement as HTMLElement;
    } else {
      currentOcrSessionRef.current = 0; // Invalidate any running OCR session
      setShowConfirmClose(false);
      setFrontFile(null);
      setBackFile(null);
      setStep("selection");
      setLayoutVersion("modern");
      userExplicitlySelectedLegacyRef.current = false;
      setFrontStatus("idle");
      setBackStatus("idle");
      setHasSaved(false);
      setUserEditedKeys({});
      setFrontOriginalBlob(null);
      setBackOriginalBlob(null);
      setFrontOriginalBaseName("");
      setBackOriginalBaseName("");
      setManualCorrectionState(null);
      setReviewedFields({
        customerName: "",
        customerBirthDate: "",
        nationality: "",
        registrationNumber: "",
        gender: "",
        visaType: "",
        issueDate: "",
        stayStartDate: "",
        stayEndDate: "",
        customerAddress: "",
        stayPeriodTable: [],
        addressHistoryTable: [],
      });
      setFrontPdfPage(1);
      setBackPdfPage(1);
      setFrontPdfPageCount(0);
      setBackPdfPageCount(0);
      setFrontPdfError(null);
      setBackPdfError(null);
      setFrontPdfLoading(false);
      setBackPdfLoading(false);
      if (previousActiveElementRef.current) {
        previousActiveElementRef.current.focus();
      }
      cleanupStatusOfStayPreviewUrls();
      cleanupFieldPreviewUrls();
    }
  }, [isOpen, setFrontStatus, setBackStatus]);

  // Body class toggle for hiding background floating widgets (e.g. messenger icon)
  useEffect(() => {
    if (isOpen) {
      document.body.classList.add("ocr-modal-open");
    } else {
      document.body.classList.remove("ocr-modal-open");
    }
    return () => {
      document.body.classList.remove("ocr-modal-open");
    };
  }, [isOpen]);

  // Today OCR count tracking (Daily 1,500 Limit Deduction)
  const DAILY_OCR_LIMIT = 1500;

  const getTodayKey = () => {
    const d = new Date();
    return `namu_ocr_count_${d.getFullYear()}_${d.getMonth() + 1}_${d.getDate()}`;
  };

  const [todayOcrCount, setTodayOcrCount] = useState<number>(() => {
    try {
      const saved = localStorage.getItem(getTodayKey());
      return saved ? parseInt(saved, 10) : 0;
    } catch {
      return 0;
    }
  });

  const remainingOcrCount = Math.max(0, DAILY_OCR_LIMIT - todayOcrCount);

  const incrementTodayOcrCount = () => {
    setTodayOcrCount((prev) => {
      const next = prev + 1;
      try {
        localStorage.setItem(getTodayKey(), next.toString());
      } catch (e) {
        console.warn("Failed to save OCR count to localStorage", e);
      }
      return next;
    });
  };

  // Lock and restore body overflow
  useEffect(() => {
    if (isOpen) {
      const originalOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
      return () => {
        document.body.style.overflow = originalOverflow;
      };
    }
  }, [isOpen]);

  type CloseReason = "close_button" | "backdrop" | "escape" | "cancel" | "save_success" | "parent_unmount";

  const hasUnsavedChanges = (): boolean => {
    if (hasSaved) return false;
    
    if (frontFile !== null || backFile !== null) return true;
    
    const hasAnyFieldVal = 
      reviewedFields.customerName !== "" ||
      reviewedFields.customerBirthDate !== "" ||
      reviewedFields.nationality !== "" ||
      reviewedFields.registrationNumber !== "" ||
      reviewedFields.gender !== "" ||
      reviewedFields.visaType !== "" ||
      reviewedFields.issueDate !== "" ||
      reviewedFields.stayEndDate !== "";
      
    if (hasAnyFieldVal) return true;
    if (step === "review") return true;
    if (frontStatus === "upload_failed" || backStatus === "upload_failed") return true;
    
    return false;
  };

  const requestClose = (reason: CloseReason) => {
    if (reason === "save_success" || reason === "parent_unmount") {
      onClose();
      return;
    }

    if (isSubmitting) {
      alert("저장 중에는 창을 닫을 수 없습니다.");
      return;
    }

    if (hasUnsavedChanges()) {
      setShowConfirmClose(true);
    } else {
      onClose();
    }
  };

  // Handle Escape key
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        
        if (zoomedImage) {
          setZoomedImage(null);
        } else if (showConfirmClose) {
          setShowConfirmClose(false);
        } else {
          requestClose("escape");
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [isOpen, frontFile, backFile, step, hasSaved, showConfirmClose, isSubmitting, frontStatus, backStatus, reviewedFields]);

  // Auto-derive stayStartDate, stayEndDate, and customerAddress from table rows if not user-edited
  useEffect(() => {
    const hasStayPeriod = reviewedFields.stayPeriodTable && reviewedFields.stayPeriodTable.length > 0;
    const derivedStart = hasStayPeriod ? parseStayPeriodStart(reviewedFields.stayPeriodTable[0]) : "";
    const derivedEnd = hasStayPeriod ? parseStayPeriodEnd(reviewedFields.stayPeriodTable[reviewedFields.stayPeriodTable.length - 1]) : "";

    const hasAddrHistory = reviewedFields.addressHistoryTable && reviewedFields.addressHistoryTable.length > 0;
    const derivedAddr = hasAddrHistory ? extractAddressFromRow(reviewedFields.addressHistoryTable[reviewedFields.addressHistoryTable.length - 1]) : "";

    setReviewedFields((prev) => {
      const next = { ...prev };
      let updated = false;

      if (!userEditedKeys.stayStartDate && derivedStart && prev.stayStartDate !== derivedStart) {
        next.stayStartDate = derivedStart;
        updated = true;
      }
      if (!userEditedKeys.stayEndDate && derivedEnd && prev.stayEndDate !== derivedEnd) {
        next.stayEndDate = derivedEnd;
        updated = true;
      }
      if (!userEditedKeys.customerAddress && derivedAddr && prev.customerAddress !== derivedAddr) {
        next.customerAddress = derivedAddr;
        updated = true;
      }

      return updated ? next : prev;
    });
  }, [reviewedFields.stayPeriodTable, reviewedFields.addressHistoryTable, userEditedKeys]);

  const handleCardTypeChange = (type: "alien_registration_card_blue" | "overseas_korean_resident_card_yellow" | "permanent_resident_card_green") => {
    setCardType(type);
    
    // document-type changes must keep modern as the default unless the user explicitly selected legacy during the current session
    let targetVersion: ResidenceLayoutVersion = "modern";
    if (userExplicitlySelectedLegacyRef.current) {
      targetVersion = "legacy";
    }
    
    if (targetVersion !== layoutVersion) {
      setLayoutVersion(targetVersion);
      currentOcrSessionRef.current = 0;
      setOcrDiagnostics({});
    }

    // Invalidate OCR results affected by card type assumptions
    setReviewedFields({
      customerName: "",
      customerBirthDate: "",
      nationality: "",
      registrationNumber: "",
      gender: "",
      visaType: "",
      issueDate: "",
      stayStartDate: "",
      stayEndDate: "",
      customerAddress: "",
      stayPeriodTable: [],
      addressHistoryTable: [],
    });
    setUserEditedKeys({});
    if (frontFile) setFrontStatus("not_started");
    if (backFile) setBackStatus("not_started");
  };

  const handleLayoutVersionChange = (version: ResidenceLayoutVersion) => {
    if (version === "legacy") {
      userExplicitlySelectedLegacyRef.current = true;
    } else {
      userExplicitlySelectedLegacyRef.current = false;
    }
    if (version === layoutVersion) return;
    setLayoutVersion(version);
    // Invalidate any running OCR session
    currentOcrSessionRef.current = 0;
    
    // Reset statuses (but keep the files selected)
    if (frontFile) {
      setFrontStatus("not_started");
    } else {
      setFrontStatus("idle");
    }
    
    if (backFile) {
      setBackStatus("not_started");
    } else {
      setBackStatus("idle");
    }
    
    // Clear OCR results and diagnostic details
    setOcrDiagnostics({});
    setUserEditedKeys({});
    setReviewedFields({
      customerName: "",
      customerBirthDate: "",
      nationality: "",
      registrationNumber: "",
      gender: "",
      visaType: "",
      issueDate: "",
      stayStartDate: "",
      stayEndDate: "",
      customerAddress: "",
      stayPeriodTable: [],
      addressHistoryTable: [],
    });
    
    // Go back to selection step if in review, as we've changed layout and need to run OCR again
    setStep("selection");
  };

  // Helper parsing functions for cropped Residence Card front fields
  const parseAlienRegistrationNumber = (rawText: string): string => {
    if (!rawText) return "";
    let cleaned = rawText.replace(/[^0-9-]/g, "");
    const digits = cleaned.replace(/[^0-9]/g, "");
    if (digits.length === 13) {
      return `${digits.slice(0, 6)}-${digits.slice(6)}`;
    }
    const firstHyphenIndex = cleaned.indexOf("-");
    if (firstHyphenIndex !== -1) {
      const before = cleaned.substring(0, firstHyphenIndex).replace(/[^0-9]/g, "");
      const after = cleaned.substring(firstHyphenIndex + 1).replace(/[^0-9]/g, "");
      return after ? `${before}-${after}` : before;
    }
    return cleaned;
  };

  const parseGender = (rawText: string, parsedRegNum: string): string => {
    // Priority 1: Use the parsed alienRegistrationNumber (first digit after the hyphen)
    if (parsedRegNum) {
      const hyphenIndex = parsedRegNum.indexOf("-");
      if (hyphenIndex !== -1 && hyphenIndex < parsedRegNum.length - 1) {
        const afterHyphen = parsedRegNum.substring(hyphenIndex + 1).replace(/[^0-9]/g, "");
        if (afterHyphen.length > 0) {
          const digit = afterHyphen.charAt(0);
          if (digit === "5" || digit === "7") {
            return "남성";
          }
          if (digit === "6" || digit === "8") {
            return "여성";
          }
        }
      }
      // Fallback if hyphen is missing but we have digits
      const digits = parsedRegNum.replace(/[^0-9]/g, "");
      if (digits.length >= 7) {
        const seventhDigit = digits.charAt(6);
        if (["5", "7"].includes(seventhDigit)) {
          return "남성";
        }
        if (["6", "8"].includes(seventhDigit)) {
          return "여성";
        }
      }
    }

    // Priority 2: Use the existing gender OCR crop only when it recognizes 5, 6, 7, or 8
    if (rawText) {
      const cropDigits = rawText.replace(/[^0-9]/g, "");
      if (cropDigits.length > 0) {
        const firstCropDigit = cropDigits.charAt(0);
        if (firstCropDigit === "5" || firstCropDigit === "7") {
          return "남성";
        }
        if (firstCropDigit === "6" || firstCropDigit === "8") {
          return "여성";
        }
      }
    }

    return "";
  };

  const parseFullName = (rawText: string): string => {
    if (!rawText) return "";
    const lines = rawText.split("\n");
    let bestCandidateWords: string[] = [];
    let bestScore = -1;

    for (let line of lines) {
      // Reject lines with fewer than 4 English letters
      const englishLettersCount = (line.match(/[A-Za-z]/g) || []).length;
      if (englishLettersCount < 4) {
        continue;
      }

      // Remove labels and punctuation
      let cleaned = line.replace(/성명|NAME|Name/gi, " ");
      cleaned = cleaned.replace(/[.:;,\-_!?~()[\]{}<>"'/\\+=*&^%$#@|]/g, " ");
      // Keep only English letters and spaces
      cleaned = cleaned.replace(/[^A-Za-z\s]/g, " ");

      // Split into words, remove empty, and remove isolated one-character noise
      const words = cleaned.split(/\s+/).map(w => w.trim()).filter(w => w.length > 0);
      const wordsNoNoise = words.filter(w => w.length > 1);

      if (wordsNoNoise.length === 0) {
        continue;
      }

      // Score candidates by English-letter count and meaningful word length
      const letterCount = wordsNoNoise.join("").length;
      const maxWordLen = Math.max(...wordsNoNoise.map(w => w.length), 0);
      const score = letterCount + maxWordLen;

      if (score > bestScore) {
        bestScore = score;
        bestCandidateWords = wordsNoNoise;
      }
    }

    if (bestCandidateWords.length > 0) {
      // Normalize to uppercase with single spaces and remove trailing isolated noise
      return bestCandidateWords.join(" ").toUpperCase();
    }

    // Fallback if no lines survived the filtering: basic cleanup of entire rawText
    let cleaned = rawText.replace(/성명|NAME|Name/gi, " ");
    cleaned = cleaned.replace(/[.:;,\-_!?~()[\]{}<>"'/\\+=*&^%$#@|]/g, " ");
    cleaned = cleaned.replace(/[^A-Za-z\s]/g, " ");
    const words = cleaned.split(/\s+/).map(w => w.trim()).filter(w => w.length > 1);
    return words.join(" ").toUpperCase();
  };

  const NATIONALITY_MAP: Record<string, string> = {
    "중국": "CHN", "CHINA": "CHN",
    "베트남": "VNM", "VIETNAM": "VNM",
    "우즈베키스탄": "UZB", "UZBEKISTAN": "UZB",
    "필리핀": "PHL", "PHILIPPINES": "PHL",
    "캄보디아": "KHM", "CAMBODIA": "KHM",
    "태국": "THA", "THAILAND": "THA",
    "인도네시아": "IDN", "INDONESIA": "IDN",
    "몽골": "MNG", "MONGOLIA": "MNG",
    "네팔": "NPL", "NEPAL": "NPL",
    "미얀마": "MMR", "MYANMAR": "MMR",
    "러시아": "RUS", "RUSSIA": "RUS",
    "미국": "USA", "UNITED STATES": "USA",
    "일본": "JPN", "JAPAN": "JPN",
    "캐나다": "CAN", "CANADA": "CAN",
    "대만": "TWN", "TAIWAN": "TWN",
    "한국": "KOR", "KOREA": "KOR", "대한민국": "KOR"
  };

  const parseNationality = (rawText: string): string => {
    if (!rawText) return "";
    const upper = rawText.toUpperCase().trim();
    const threeLetterMatch = upper.match(/\b([A-Z]{3})\b/);
    if (threeLetterMatch) {
      return threeLetterMatch[1];
    }
    for (const [key, code] of Object.entries(NATIONALITY_MAP)) {
      if (upper.includes(key)) {
        return code;
      }
    }
    const fallbackMatch = upper.replace(/[^A-Z]/g, "").slice(0, 3);
    if (fallbackMatch.length === 3) {
      return fallbackMatch;
    }
    return "";
  };

  const parseStatusOfStayFromRaw = (rawText: string): string => {
    if (!rawText) return "";
    const normalized = rawText
      .toUpperCase()
      // Replace all dash-like unicode characters (including standard hyphens) with '-'
      .replace(/[\u2012\u2013\u2014\u2015\u2043]/g, "-")
      // Replace spaces around hyphens with just '-'
      .replace(/\s*-\s*/g, "-");

    const match = normalized.match(/([A-Z]-\d+(?:-[A-Z0-9]+)*)/);
    if (match) {
      return match[1];
    }
    return "";
  };

  const parseStatusOfStay = (rawText: string): string => {
    return parseStatusOfStayFromRaw(rawText);
  };

  const loadCropImage = (blob: Blob): Promise<HTMLImageElement> => {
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
  };

  const computeOtsuThreshold = (data: Uint8ClampedArray): number => {
    const histogram = new Array(256).fill(0);
    const total = data.length / 4;
    
    // Build histogram
    for (let i = 0; i < data.length; i += 4) {
      const gray = Math.round(0.2126 * data[i] + 0.7152 * data[i+1] + 0.0722 * data[i+2]);
      histogram[gray]++;
    }
    
    let sum = 0;
    for (let i = 0; i < 256; i++) {
      sum += i * histogram[i];
    }
    
    let sumB = 0;
    let wB = 0;
    let wF = 0;
    let maxVariance = 0;
    let threshold = 128; // Default fallback
    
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
  };

  const checkCropVisibilityAndVariation = async (blob: Blob, rect: { width: number; height: number }): Promise<{ isValid: boolean; error?: string }> => {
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
      if (!ctx) {
        return { isValid: false, error: "Canvas context not available" };
      }
      ctx.drawImage(img, 0, 0);
      const imgData = ctx.getImageData(0, 0, img.width, img.height);
      const data = imgData.data;

      let minVal = 255;
      let maxVal = 0;
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const gray = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        if (gray < minVal) minVal = gray;
        if (gray > maxVal) maxVal = gray;
      }

      // If difference between min and max pixel intensity is too low, there's no visible pixel variation
      if (maxVal - minVal < 15) {
        return { isValid: false, error: `No visible pixel variation detected in crop (intensity range: ${Math.round(maxVal - minVal)})` };
      }

      return { isValid: true };
    } catch (e: any) {
      return { isValid: false, error: `Failed to load or validate crop image: ${e.message}` };
    }
  };

  const createOcrCandidates = async (blob: Blob): Promise<{ grayscale: Blob, highContrast: Blob, binary: Blob }> => {
    const img = await loadCropImage(blob);
    const scale = 4; // Enlarge 4x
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

    // 1. Candidate 1: Grayscale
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

    // 2. Candidate 2: High Contrast
    ctx.drawImage(img, 0, 0, img.width, img.height, 0, 0, width, height);
    const imgData2 = ctx.getImageData(0, 0, width, height);
    const data2 = imgData2.data;
    const contrast = 2.5; // High contrast factor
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

    // 3. Candidate 3: Binary-threshold using Otsu's thresholding
    ctx.drawImage(img, 0, 0, img.width, img.height, 0, 0, width, height);
    const imgData3 = ctx.getImageData(0, 0, width, height);
    const data3 = imgData3.data;
    
    // Compute Otsu threshold
    const otsuThreshold = computeOtsuThreshold(data3);
    
    // Apply Otsu Threshold
    for (let i = 0; i < data3.length; i += 4) {
      const gray = 0.2126 * data3[i] + 0.7152 * data3[i+1] + 0.0722 * data3[i+2];
      const binary = gray >= otsuThreshold ? 255 : 0;
      data3[i] = binary;
      data3[i+1] = binary;
      data3[i+2] = binary;
    }

    // Check background to ensure black text on white background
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

    return {
      grayscale: grayscaleBlob,
      highContrast: highContrastBlob,
      binary: binaryBlob
    };
  };

  const sharpenImageData = (imgData: ImageData): ImageData => {
    const width = imgData.width;
    const height = imgData.height;
    const input = imgData.data;
    const output = new Uint8ClampedArray(input.length);
    
    // Copy input to output initially (covers alpha and borders)
    for (let i = 0; i < input.length; i++) {
      output[i] = input[i];
    }
    
    // Kernel:
    //  0  -1   0
    // -1   5  -1
    //  0  -1   0
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const idx = (y * width + x) * 4;
        
        for (let c = 0; c < 3; c++) { // R, G, B channels
          const currentVal = input[idx + c];
          const topVal = input[((y - 1) * width + x) * 4 + c];
          const bottomVal = input[((y + 1) * width + x) * 4 + c];
          const leftVal = input[(y * width + (x - 1)) * 4 + c];
          const rightVal = input[(y * width + (x + 1)) * 4 + c];
          
          let sharpened = 5 * currentVal - topVal - bottomVal - leftVal - rightVal;
          if (sharpened < 0) sharpened = 0;
          if (sharpened > 255) sharpened = 255;
          output[idx + c] = sharpened;
        }
      }
    }
    
    return new ImageData(output, width, height);
  };

  const adaptiveThreshold = (imgData: ImageData, windowSize: number, C: number, invert: boolean = false): ImageData => {
    const width = imgData.width;
    const height = imgData.height;
    const input = imgData.data;
    const output = new Uint8ClampedArray(input.length);
    
    // Convert/Ensure grayscale and build integral image
    const grays = new Float32Array(width * height);
    for (let i = 0; i < input.length; i += 4) {
      const gray = 0.2126 * input[i] + 0.7152 * input[i+1] + 0.0722 * input[i+2];
      grays[i / 4] = gray;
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
        
        output[idx] = val;
        output[idx + 1] = val;
        output[idx + 2] = val;
        output[idx + 3] = 255;
      }
    }
    
    return new ImageData(output, width, height);
  };

  const createBlackhatIssueDateCandidate = async (paddedCropBlob: Blob): Promise<Blob> => {
    const img = await loadCropImage(paddedCropBlob);
    const cv = await loadOpenCv();
    
    const tempCanvas = document.createElement("canvas");
    tempCanvas.width = img.width;
    tempCanvas.height = img.height;
    const tempCtx = tempCanvas.getContext("2d");
    if (!tempCtx) throw new Error("Could not get temp canvas context for OpenCV");
    tempCtx.drawImage(img, 0, 0);
    const imgData = tempCtx.getImageData(0, 0, img.width, img.height);
    
    const src = new cv.Mat(img.height, img.width, cv.CV_8UC4);
    src.data.set(imgData.data);
    
    const gray = new cv.Mat();
    cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
    
    const blackhat = new cv.Mat();
    const rectKernel = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(15, 15));
    cv.morphologyEx(gray, blackhat, cv.MORPH_BLACKHAT, rectKernel);
    
    const thresh = new cv.Mat();
    cv.threshold(blackhat, thresh, 0, 255, cv.THRESH_BINARY | cv.THRESH_OTSU);
    
    const closed = new cv.Mat();
    const closeKernel = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(3, 1));
    cv.morphologyEx(thresh, closed, cv.MORPH_CLOSE, closeKernel);
    
    const inverted = new cv.Mat();
    cv.bitwise_not(closed, inverted);
    
    const enlarged = new cv.Mat();
    const dsize = new cv.Size(img.width * 8, img.height * 8);
    cv.resize(inverted, enlarged, dsize, 0, 0, cv.INTER_CUBIC);
    
    const resultCanvas = document.createElement("canvas");
    resultCanvas.width = img.width * 8;
    resultCanvas.height = img.height * 8;
    const resultCtx = resultCanvas.getContext("2d");
    if (!resultCtx) throw new Error("Could not get result canvas context");
    
    const finalRgba = new cv.Mat();
    cv.cvtColor(enlarged, finalRgba, cv.COLOR_GRAY2RGBA);
    
    const finalImgData = new ImageData(
      new Uint8ClampedArray(finalRgba.data),
      finalRgba.cols,
      finalRgba.rows
    );
    resultCtx.putImageData(finalImgData, 0, 0);
    
    const resultBlob = await new Promise<Blob>((resolve, reject) => {
      resultCanvas.toBlob((b) => {
        if (b) resolve(b);
        else reject(new Error("Failed to create blackhat candidate blob"));
      }, "image/png", 1.0);
    });
    
    src.delete();
    gray.delete();
    rectKernel.delete();
    blackhat.delete();
    thresh.delete();
    closed.delete();
    closeKernel.delete();
    inverted.delete();
    enlarged.delete();
    finalRgba.delete();
    
    return resultBlob;
  };

  const createTightOriginalColorCandidate = async (tightCropBlob: Blob): Promise<Blob> => {
    const img = await loadCropImage(tightCropBlob);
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
    
    const rgb = new cv.Mat();
    cv.cvtColor(src, rgb, cv.COLOR_RGBA2RGB);
    
    // 1. Mild 3x3 median blur
    const blurred = new cv.Mat();
    cv.medianBlur(rgb, blurred, 3);
    
    // 2. Enlarge 6x
    const enlarged = new cv.Mat();
    const dsize = new cv.Size(img.width * 6, img.height * 6);
    cv.resize(blurred, enlarged, dsize, 0, 0, cv.INTER_CUBIC);
    
    // 3. Light sharpening using standard spatial kernel
    const sharpened = new cv.Mat();
    const kernelData = new Float32Array([
       0, -1,  0,
      -1,  5, -1,
       0, -1,  0
    ]);
    const kernel = cv.matFromArray(3, 3, cv.CV_32F, kernelData);
    cv.filter2D(enlarged, sharpened, -1, kernel);
    
    const finalRgba = new cv.Mat();
    cv.cvtColor(sharpened, finalRgba, cv.COLOR_RGB2RGBA);
    
    const resultCanvas = document.createElement("canvas");
    resultCanvas.width = img.width * 6;
    resultCanvas.height = img.height * 6;
    const resultCtx = resultCanvas.getContext("2d");
    if (!resultCtx) throw new Error("Could not get result canvas context");
    
    const finalImgData = new ImageData(
      new Uint8ClampedArray(finalRgba.data),
      finalRgba.cols,
      finalRgba.rows
    );
    resultCtx.putImageData(finalImgData, 0, 0);
    
    const resultBlob = await new Promise<Blob>((resolve, reject) => {
      resultCanvas.toBlob((b) => {
        if (b) resolve(b);
        else reject(new Error("Failed to create tight original color candidate blob"));
      }, "image/png", 1.0);
    });
    
    src.delete();
    rgb.delete();
    blurred.delete();
    enlarged.delete();
    kernel.delete();
    sharpened.delete();
    finalRgba.delete();
    
    return resultBlob;
  };

  const createDarkNeutralInkMaskCandidate = async (tightCropBlob: Blob): Promise<Blob> => {
    const img = await loadCropImage(tightCropBlob);
    const cv = await loadOpenCv();
    
    const tempCanvas = document.createElement("canvas");
    tempCanvas.width = img.width;
    tempCanvas.height = img.height;
    const tempCtx = tempCanvas.getContext("2d");
    if (!tempCtx) throw new Error("Could not get temp canvas context");
    tempCtx.drawImage(img, 0, 0);
    const imgData = tempCtx.getImageData(0, 0, img.width, img.height);
    
    // Calculate darkness: 255 - max(R, G, B)
    const darkMat = new cv.Mat(img.height, img.width, cv.CV_8UC1);
    const darkData = new Uint8Array(img.width * img.height);
    for (let i = 0; i < imgData.data.length; i += 4) {
      const r = imgData.data[i];
      const g = imgData.data[i+1];
      const b = imgData.data[i+2];
      const maxVal = Math.max(r, g, b);
      darkData[i / 4] = 255 - maxVal;
    }
    darkMat.data.set(darkData);
    
    // Otsu threshold
    const threshMat = new cv.Mat();
    cv.threshold(darkMat, threshMat, 0, 255, cv.THRESH_BINARY | cv.THRESH_OTSU);
    
    // Light horizontal closing (3x1 rectangle)
    const closeKernel = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(3, 1));
    const closedMat = new cv.Mat();
    cv.morphologyEx(threshMat, closedMat, cv.MORPH_CLOSE, closeKernel);
    
    // Black text on white background (invert)
    const invertedMat = new cv.Mat();
    cv.bitwise_not(closedMat, invertedMat);
    
    // Enlarge 8x
    const enlarged = new cv.Mat();
    const dsize = new cv.Size(img.width * 8, img.height * 8);
    cv.resize(invertedMat, enlarged, dsize, 0, 0, cv.INTER_CUBIC);
    
    const finalRgba = new cv.Mat();
    cv.cvtColor(enlarged, finalRgba, cv.COLOR_GRAY2RGBA);
    
    const resultCanvas = document.createElement("canvas");
    resultCanvas.width = img.width * 8;
    resultCanvas.height = img.height * 8;
    const resultCtx = resultCanvas.getContext("2d");
    if (!resultCtx) throw new Error("Could not get result canvas context");
    
    const finalImgData = new ImageData(
      new Uint8ClampedArray(finalRgba.data),
      finalRgba.cols,
      finalRgba.rows
    );
    resultCtx.putImageData(finalImgData, 0, 0);
    
    const resultBlob = await new Promise<Blob>((resolve, reject) => {
      resultCanvas.toBlob((b) => {
        if (b) resolve(b);
        else reject(new Error("Failed to create dark-neutral ink mask candidate blob"));
      }, "image/png", 1.0);
    });
    
    darkMat.delete();
    threshMat.delete();
    closeKernel.delete();
    closedMat.delete();
    invertedMat.delete();
    enlarged.delete();
    finalRgba.delete();
    
    return resultBlob;
  };

  const createOriginalColorIssueDateCandidate = async (paddedCropBlob: Blob): Promise<Blob> => {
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
    
    const rgb = new cv.Mat();
    cv.cvtColor(src, rgb, cv.COLOR_RGBA2RGB);
    
    // 1. Mild 3x3 median blur
    const blurred = new cv.Mat();
    cv.medianBlur(rgb, blurred, 3);
    
    // 2. Enlarge 4x
    const enlarged = new cv.Mat();
    const dsize = new cv.Size(img.width * 4, img.height * 4);
    cv.resize(blurred, enlarged, dsize, 0, 0, cv.INTER_CUBIC);
    
    // 3. Light sharpening using standard spatial kernel
    const sharpened = new cv.Mat();
    const kernelData = new Float32Array([
       0, -1,  0,
      -1,  5, -1,
       0, -1,  0
    ]);
    const kernel = cv.matFromArray(3, 3, cv.CV_32F, kernelData);
    cv.filter2D(enlarged, sharpened, -1, kernel);
    
    const finalRgba = new cv.Mat();
    cv.cvtColor(sharpened, finalRgba, cv.COLOR_RGB2RGBA);
    
    const resultCanvas = document.createElement("canvas");
    resultCanvas.width = img.width * 4;
    resultCanvas.height = img.height * 4;
    const resultCtx = resultCanvas.getContext("2d");
    if (!resultCtx) throw new Error("Could not get result canvas context");
    
    const finalImgData = new ImageData(
      new Uint8ClampedArray(finalRgba.data),
      finalRgba.cols,
      finalRgba.rows
    );
    resultCtx.putImageData(finalImgData, 0, 0);
    
    const resultBlob = await new Promise<Blob>((resolve, reject) => {
      resultCanvas.toBlob((b) => {
        if (b) resolve(b);
        else reject(new Error("Failed to create original-color candidate blob"));
      }, "image/png", 1.0);
    });
    
    src.delete();
    rgb.delete();
    blurred.delete();
    enlarged.delete();
    kernel.delete();
    sharpened.delete();
    finalRgba.delete();
    
    return resultBlob;
  };

  const createRedChannelIssueDateCandidate = async (paddedCropBlob: Blob): Promise<Blob> => {
    const img = await loadCropImage(paddedCropBlob);
    const cv = await loadOpenCv();
    
    const tempCanvas = document.createElement("canvas");
    tempCanvas.width = img.width;
    tempCanvas.height = img.height;
    const tempCtx = tempCanvas.getContext("2d");
    if (!tempCtx) throw new Error("Could not get temp canvas context");
    tempCtx.drawImage(img, 0, 0);
    const imgData = tempCtx.getImageData(0, 0, img.width, img.height);
    
    // 1. Extract red channel manually
    const redMat = new cv.Mat(img.height, img.width, cv.CV_8UC1);
    const redData = new Uint8Array(img.width * img.height);
    for (let i = 0; i < imgData.data.length; i += 4) {
      redData[i / 4] = imgData.data[i]; // R
    }
    redMat.data.set(redData);
    
    // 2. CLAHE contrast enhancement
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
    
    // 3. Enlarge 4x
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
    
    const finalImgData = new ImageData(
      new Uint8ClampedArray(finalRgba.data),
      finalRgba.cols,
      finalRgba.rows
    );
    resultCtx.putImageData(finalImgData, 0, 0);
    
    const resultBlob = await new Promise<Blob>((resolve, reject) => {
      resultCanvas.toBlob((b) => {
        if (b) resolve(b);
        else reject(new Error("Failed to create red-channel candidate blob"));
      }, "image/png", 1.0);
    });
    
    redMat.delete();
    claheMat.delete();
    enlarged.delete();
    finalRgba.delete();
    
    return resultBlob;
  };

  const createGreenChannelIssueDateCandidate = async (paddedCropBlob: Blob): Promise<Blob> => {
    const img = await loadCropImage(paddedCropBlob);
    const cv = await loadOpenCv();
    
    const tempCanvas = document.createElement("canvas");
    tempCanvas.width = img.width;
    tempCanvas.height = img.height;
    const tempCtx = tempCanvas.getContext("2d");
    if (!tempCtx) throw new Error("Could not get temp canvas context");
    tempCtx.drawImage(img, 0, 0);
    const imgData = tempCtx.getImageData(0, 0, img.width, img.height);
    
    // 1. Extract green channel manually
    const greenMat = new cv.Mat(img.height, img.width, cv.CV_8UC1);
    const greenData = new Uint8Array(img.width * img.height);
    for (let i = 0; i < imgData.data.length; i += 4) {
      greenData[i / 4] = imgData.data[i + 1]; // G
    }
    greenMat.data.set(greenData);
    
    // 2. CLAHE contrast enhancement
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
    
    // 3. Enlarge 4x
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
    
    const finalImgData = new ImageData(
      new Uint8ClampedArray(finalRgba.data),
      finalRgba.cols,
      finalRgba.rows
    );
    resultCtx.putImageData(finalImgData, 0, 0);
    
    const resultBlob = await new Promise<Blob>((resolve, reject) => {
      resultCanvas.toBlob((b) => {
        if (b) resolve(b);
        else reject(new Error("Failed to create green-channel candidate blob"));
      }, "image/png", 1.0);
    });
    
    greenMat.delete();
    claheMat.delete();
    enlarged.delete();
    finalRgba.delete();
    
    return resultBlob;
  };

  const createIssueDateOcrCandidates = async (blob: Blob): Promise<{ grayscale: Blob, adaptive: Blob, invertedAdaptive: Blob }> => {
    const img = await loadCropImage(blob);
    const scale = 6; // 6x enlarge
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

    // 1. Grayscale + Sharpening
    ctx.drawImage(img, 0, 0, img.width, img.height, 0, 0, width, height);
    const imgData1 = ctx.getImageData(0, 0, width, height);
    const data1 = imgData1.data;
    for (let i = 0; i < data1.length; i += 4) {
      const gray = 0.2126 * data1[i] + 0.7152 * data1[i+1] + 0.0722 * data1[i+2];
      data1[i] = gray;
      data1[i+1] = gray;
      data1[i+2] = gray;
    }
    const sharpenedData = sharpenImageData(imgData1);
    ctx.putImageData(sharpenedData, 0, 0);
    const grayscaleBlob = await toBlob(canvas);

    // 2. Adaptive Threshold
    ctx.drawImage(img, 0, 0, img.width, img.height, 0, 0, width, height);
    const imgData2 = ctx.getImageData(0, 0, width, height);
    const adaptiveData = adaptiveThreshold(imgData2, 15, 10, false);
    ctx.putImageData(adaptiveData, 0, 0);
    const adaptiveBlob = await toBlob(canvas);

    // 3. Inverted Adaptive Threshold
    ctx.drawImage(img, 0, 0, img.width, img.height, 0, 0, width, height);
    const imgData3 = ctx.getImageData(0, 0, width, height);
    const invertedAdaptiveData = adaptiveThreshold(imgData3, 15, 10, true);
    ctx.putImageData(invertedAdaptiveData, 0, 0);
    const invertedAdaptiveBlob = await toBlob(canvas);

    return {
      grayscale: grayscaleBlob,
      adaptive: adaptiveBlob,
      invertedAdaptive: invertedAdaptiveBlob
    };
  };

  const createOriginalColorNationalityCandidate = async (paddedCropBlob: Blob): Promise<Blob> => {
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
    
    const rgb = new cv.Mat();
    cv.cvtColor(src, rgb, cv.COLOR_RGBA2RGB);
    
    // 1. Mild 3x3 median blur
    const blurred = new cv.Mat();
    cv.medianBlur(rgb, blurred, 3);
    
    // 2. Enlarge 4x
    const enlarged = new cv.Mat();
    const dsize = new cv.Size(img.width * 4, img.height * 4);
    cv.resize(blurred, enlarged, dsize, 0, 0, cv.INTER_CUBIC);
    
    // 3. Light sharpening using standard spatial kernel
    const sharpened = new cv.Mat();
    const kernelData = new Float32Array([
       0, -1,  0,
      -1,  5, -1,
       0, -1,  0
    ]);
    const kernel = cv.matFromArray(3, 3, cv.CV_32F, kernelData);
    cv.filter2D(enlarged, sharpened, -1, kernel);
    
    const finalRgba = new cv.Mat();
    cv.cvtColor(sharpened, finalRgba, cv.COLOR_RGB2RGBA);
    
    const resultCanvas = document.createElement("canvas");
    resultCanvas.width = img.width * 4;
    resultCanvas.height = img.height * 4;
    const resultCtx = resultCanvas.getContext("2d");
    if (!resultCtx) throw new Error("Could not get result canvas context");
    
    const finalImgData = new ImageData(
      new Uint8ClampedArray(finalRgba.data),
      finalRgba.cols,
      finalRgba.rows
    );
    resultCtx.putImageData(finalImgData, 0, 0);
    
    const resultBlob = await new Promise<Blob>((resolve, reject) => {
      resultCanvas.toBlob((b) => {
        if (b) resolve(b);
        else reject(new Error("Failed to create original-color nationality candidate blob"));
      }, "image/png", 1.0);
    });
    
    src.delete();
    rgb.delete();
    blurred.delete();
    enlarged.delete();
    kernel.delete();
    sharpened.delete();
    finalRgba.delete();
    
    return resultBlob;
  };

  const createRedChannelNationalityCandidate = async (paddedCropBlob: Blob): Promise<Blob> => {
    const img = await loadCropImage(paddedCropBlob);
    const cv = await loadOpenCv();
    
    const tempCanvas = document.createElement("canvas");
    tempCanvas.width = img.width;
    tempCanvas.height = img.height;
    const tempCtx = tempCanvas.getContext("2d");
    if (!tempCtx) throw new Error("Could not get temp canvas context");
    tempCtx.drawImage(img, 0, 0);
    const imgData = tempCtx.getImageData(0, 0, img.width, img.height);
    
    // 1. Extract red channel manually
    const redMat = new cv.Mat(img.height, img.width, cv.CV_8UC1);
    const redData = new Uint8Array(img.width * img.height);
    for (let i = 0; i < imgData.data.length; i += 4) {
      redData[i / 4] = imgData.data[i]; // R
    }
    redMat.data.set(redData);
    
    // 2. CLAHE contrast enhancement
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
    
    // 3. Enlarge 4x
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
    
    const finalImgData = new ImageData(
      new Uint8ClampedArray(finalRgba.data),
      finalRgba.cols,
      finalRgba.rows
    );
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
  };

  const createGreenChannelNationalityCandidate = async (paddedCropBlob: Blob): Promise<Blob> => {
    const img = await loadCropImage(paddedCropBlob);
    const cv = await loadOpenCv();
    
    const tempCanvas = document.createElement("canvas");
    tempCanvas.width = img.width;
    tempCanvas.height = img.height;
    const tempCtx = tempCanvas.getContext("2d");
    if (!tempCtx) throw new Error("Could not get temp canvas context");
    tempCtx.drawImage(img, 0, 0);
    const imgData = tempCtx.getImageData(0, 0, img.width, img.height);
    
    // 1. Extract green channel manually
    const greenMat = new cv.Mat(img.height, img.width, cv.CV_8UC1);
    const greenData = new Uint8Array(img.width * img.height);
    for (let i = 0; i < imgData.data.length; i += 4) {
      greenData[i / 4] = imgData.data[i + 1]; // G
    }
    greenMat.data.set(greenData);
    
    // 2. CLAHE contrast enhancement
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
    
    // 3. Enlarge 4x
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
    
    const finalImgData = new ImageData(
      new Uint8ClampedArray(finalRgba.data),
      finalRgba.cols,
      finalRgba.rows
    );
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
  };

  const createHighContrastGrayscaleNationalityCandidate = async (paddedCropBlob: Blob): Promise<Blob> => {
    const img = await loadCropImage(paddedCropBlob);
    const scale = 4; // Enlarge 4x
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

    // Candidate: High Contrast Grayscale
    ctx.drawImage(img, 0, 0, img.width, img.height, 0, 0, width, height);
    const imgData = ctx.getImageData(0, 0, width, height);
    const data = imgData.data;
    const contrast = 2.5; // High contrast factor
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
  };

  const parseIssueDate = (rawText: string): string => {
    if (!rawText) return "";
    
    // Trim and remove any leading/trailing non-digit characters (except numbers at start/end)
    const cleaned = rawText.trim().replace(/^[^0-9]+|[^0-9]+$/g, "");
    
    // Configured allowed regex patterns for strict issueDate validation
    const dotRegex = /^(\d{4})\s*\.\s*(\d{2})\s*\.\s*(\d{2})$/;
    const dashRegex = /^(\d{4})\s*-\s*(\d{2})\s*-\s*(\d{2})$/;
    const slashRegex = /^(\d{4})\s*\/\s*(\d{2})\s*\/\s*(\d{2})$/;
    const spaceRegex = /^(\d{4})\s+(\d{2})\s+(\d{2})$/;
    const rawDigitsRegex = /^(\d{8})$/;
    
    let yearStr = "";
    let monthStr = "";
    let dayStr = "";
    
    let match = cleaned.match(dotRegex);
    if (!match) match = cleaned.match(dashRegex);
    if (!match) match = cleaned.match(slashRegex);
    if (!match) match = cleaned.match(spaceRegex);
    
    if (match) {
      yearStr = match[1];
      monthStr = match[2];
      dayStr = match[3];
    } else {
      const digitMatch = cleaned.match(rawDigitsRegex);
      if (digitMatch) {
        yearStr = digitMatch[1].slice(0, 4);
        monthStr = digitMatch[1].slice(4, 6);
        dayStr = digitMatch[1].slice(6, 8);
      }
    }
    
    if (!yearStr || !monthStr || !dayStr) {
      return "";
    }
    
    const year = parseInt(yearStr, 10);
    const month = parseInt(monthStr, 10);
    const day = parseInt(dayStr, 10);
    
    // Validate the real calendar date
    const isLeapYear = (y: number) => (y % 4 === 0 && y % 100 !== 0) || (y % 400 === 0);
    const daysInMonth = [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    
    if (month >= 1 && month <= 12) {
      if (day >= 1 && day <= daysInMonth[month - 1]) {
        return `${yearStr}-${monthStr}-${dayStr}`;
      }
    }
    
    return "";
  };

  const handleOcrClick = async (isRetry = false) => {
    if (!frontFile && !backFile) return;

    // Prevent overlapping OCR runs (Requirement 6)
    if (prepOcrState === "recognizing") return;

    const originalStateBeforeOcr = prepOcrState;
    setPrepOcrState("recognizing");
    setPrepOcrError(null);

    cleanupStatusOfStayPreviewUrls();
    cleanupFieldPreviewUrls();
    
    currentOcrSessionRef.current += 1;
    const sessionId = currentOcrSessionRef.current;
    
    setIsLocalOcrRunning(true);
    setOcrStepText("이미지 분석(OCR) 준비 중...");
    setOcrProgressVal(5);
    
    if (frontFile) setFrontStatus("preparing");
    if (backFile) setBackStatus("preparing");
    
    try {
      if (sessionId !== currentOcrSessionRef.current) return;

      // If we were still preparing, show message and await promises! (Requirement 4)
      if (originalStateBeforeOcr === "preparing" || (!frontPreparedFile && frontFile) || (!backPreparedFile && backFile)) {
        setOcrStepText("이미지 준비 완료 대기 중 (OpenCV 원근 보정)...");
        setOcrProgressVal(8);
        try {
          if (frontFile && frontPrepPromiseRef.current) {
            await frontPrepPromiseRef.current;
          }
          if (backFile && backPrepPromiseRef.current) {
            await backPrepPromiseRef.current;
          }
        } catch (err: any) {
          console.error("Preparation failed before OCR:", err);
          setPrepOcrState("error");
          setPrepOcrError(err?.message || "이미지 준비 과정에서 오류가 발생했습니다.");
          setIsLocalOcrRunning(false);
          alert(`이미지 준비 중 오류가 발생하여 분석을 중단합니다:\n${err?.message || "알 수 없는 오류"}`);
          return;
        }
      }

      if (sessionId !== currentOcrSessionRef.current) return;

      let latestFrontPrep = frontPreparedFile;
      let latestBackPrep = backPreparedFile;

      if (frontFile) {
        if (!latestFrontPrep && frontPrepPromiseRef.current) {
          latestFrontPrep = await frontPrepPromiseRef.current;
        }
        if (!latestFrontPrep) {
          throw new Error("앞면 이미지 준비 파일이 존재하지 않습니다.");
        }
      }

      if (backFile) {
        if (!latestBackPrep && backPrepPromiseRef.current) {
          latestBackPrep = await backPrepPromiseRef.current;
        }
        if (!latestBackPrep) {
          throw new Error("뒷면 이미지 준비 파일이 존재하지 않습니다.");
        }
      }

      if (frontFile) {
        setFrontStatus("recognizing");
      }

      let resultOcrData: any = null;
      let newDiagnostics: Record<string, any> = {};

      if (frontFile && latestFrontPrep) {
        setOcrStepText("앞면 개별 필드 크롭 및 OCR 분석 준비 중...");
        setOcrProgressVal(10);

        const docType = cardType === "overseas_korean_resident_card_yellow" ? "residence" : cardType === "permanent_resident_card_green" ? "permanent" : "registration";
        const regions = getResidenceRegions(docType, "front", layoutVersion);

        // Crop the front fields sequentially using field cropper
        const crops = await cropResidenceCardFields(latestFrontPrep, docType, "front", regions);
        
        if (sessionId !== currentOcrSessionRef.current) return;

        // Load prepared image dimensions
        const preparedImg = new Image();
        await new Promise<void>((resolve) => {
          preparedImg.onload = () => resolve();
          preparedImg.onerror = () => resolve();
          preparedImg.src = URL.createObjectURL(latestFrontPrep);
        });
        const preparedWidth = preparedImg.width || 0;
        const preparedHeight = preparedImg.height || 0;
        URL.revokeObjectURL(preparedImg.src);

        // Pre-validate crops for the selected diagnostics fields
        const fieldCropMetadata: Record<string, { rect: { x: number; y: number; width: number; height: number }; previewUrl: string; isValid: boolean; error?: string }> = {};
        for (const crop of crops) {
          if (crop.fieldName === "alienRegistrationNumber" || crop.fieldName === "issueDate" || crop.fieldName === "nationality") {
            const validation = await checkCropVisibilityAndVariation(crop.blob, crop.rect);
            const previewUrl = URL.createObjectURL(crop.blob);
            fieldPreviewUrlsRef.current.push(previewUrl);
            fieldCropMetadata[crop.fieldName] = {
              rect: crop.rect,
              previewUrl,
              isValid: validation.isValid,
              error: validation.error
            };
          }
        }

        setOcrStepText("앞면 필드별 Tesseract 인식 시작...");
        setOcrProgressVal(20);

        // Run sequential field OCR on each cropped field
        const session = new OcrSession();
        try {
          await session.init("kor+eng");
          
          const rawOcrMap: Record<string, { text: string; confidence: number; error?: string }> = {};
          
          let cropIndex = 0;
          let statusOfStayCropBlob: Blob | null = null;
          let statusOfStayCropRect: { x: number; y: number; width: number; height: number } | null = null;
          let alienRegNumCropBlob: Blob | null = null;
          let alienRegNumCropRect: { x: number; y: number; width: number; height: number } | null = null;
          let issueDateCropBlob: Blob | null = null;
          let issueDateCropRect: { x: number; y: number; width: number; height: number } | null = null;
          let nationalityCropBlob: Blob | null = null;
          let nationalityCropRect: { x: number; y: number; width: number; height: number } | null = null;
          for (const crop of crops) {
            if (sessionId !== currentOcrSessionRef.current) {
              await session.terminate();
              return;
            }
            
            setOcrStepText(`필드 인식 중: ${REGION_LABELS[crop.fieldName] || crop.fieldName}...`);
            const progress = 20 + Math.round((cropIndex / crops.length) * 45);
            setOcrProgressVal(progress);
            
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
          
          // Now run the 3 candidates for statusOfStay if we have the blob and it is valid
          let statusOfStayResults: { name: string; label: string; rawText: string; confidence: number; parsedValue: string; previewUrl?: string; error?: string }[] = [];
          let statusOfStayCropError: string | null = null;
          let statusOfStayCropWidth = 0;
          let statusOfStayCropHeight = 0;

          if (statusOfStayCropBlob && statusOfStayCropRect && sessionId === currentOcrSessionRef.current) {
            statusOfStayCropWidth = statusOfStayCropRect.width;
            statusOfStayCropHeight = statusOfStayCropRect.height;

            setOcrStepText("체류자격 영역 유효성 검사 중...");
            const validation = await checkCropVisibilityAndVariation(statusOfStayCropBlob, statusOfStayCropRect);
            if (!validation.isValid) {
              statusOfStayCropError = validation.error || "체류자격 이미지 유효성 검사 실패";
            } else {
              setOcrStepText("체류자격 다각도 OCR 분석 중...");
              try {
                const { grayscale, highContrast, binary } = await createOcrCandidates(statusOfStayCropBlob);

                // Create and track object URLs for the previews
                const grayscaleUrl = URL.createObjectURL(grayscale);
                const highContrastUrl = URL.createObjectURL(highContrast);
                const binaryUrl = URL.createObjectURL(binary);
                statusOfStayPreviewUrlsRef.current.push(grayscaleUrl, highContrastUrl, binaryUrl);

                // Candidate 1: Grayscale, kor+eng (reusing existing session)
                let c1Text = "";
                let c1Conf = 0;
                try {
                  // Explicitly set parameters, clear whitelist to prevent leaking
                  await session.setParameters({ 
                    tessedit_pageseg_mode: "7",
                    tessedit_char_whitelist: "" 
                  });
                  const c1Res = await session.recognizeWithConfidence(grayscale);
                  c1Text = c1Res.text.trim();
                  c1Conf = c1Res.confidence;
                } catch (e: any) {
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

                // Reset page seg mode and whitelist of main session back to defaults
                await session.setParameters({ 
                  tessedit_pageseg_mode: "3",
                  tessedit_char_whitelist: ""
                });

                // Boot the eng session for Candidates 2 & 3
                const engSession = new OcrSession();
                try {
                  await engSession.init("eng");

                  // Candidate 2: High Contrast, eng
                  let c2Text = "";
                  let c2Conf = 0;
                  try {
                    // Explicitly set parameters
                    await engSession.setParameters({ 
                      tessedit_pageseg_mode: "7",
                      tessedit_char_whitelist: "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-()"
                    });
                    const c2Res = await engSession.recognizeWithConfidence(highContrast);
                    c2Text = c2Res.text.trim();
                    c2Conf = c2Res.confidence;
                  } catch (e: any) {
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

                  // Candidate 3: Binary Threshold, eng
                  let c3Text = "";
                  let c3Conf = 0;
                  try {
                    // Explicitly set parameters
                    await engSession.setParameters({ 
                      tessedit_pageseg_mode: "7",
                      tessedit_char_whitelist: "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-()"
                    });
                    const c3Res = await engSession.recognizeWithConfidence(binary);
                    c3Text = c3Res.text.trim();
                    c3Conf = c3Res.confidence;
                  } catch (e: any) {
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

          const validateAndFormatRegNumCandidate = (rawText: string): { isValid: boolean; parsedValue: string } => {
            // Normalize spaces and OCR punctuation
            const cleaned = rawText.replace(/[^0-9-]/g, "").trim();
            const digits = cleaned.replace(/[^0-9]/g, "");
            if (digits.length === 13) {
              return {
                isValid: true,
                parsedValue: `${digits.slice(0, 6)}-${digits.slice(6)}`
              };
            }
            return {
              isValid: false,
              parsedValue: ""
            };
          };

          // Run the 3 candidates for alienRegistrationNumber if we have the blob and it is valid
          let alienRegNumResults: { name: string; label: string; rawText: string; confidence: number; parsedValue: string; isValid: boolean; previewUrl?: string }[] = [];
          let alienRegNumCropError: string | null = null;
          let alienRegNumCropWidth = 0;
          let alienRegNumCropHeight = 0;

          if (alienRegNumCropBlob && alienRegNumCropRect && sessionId === currentOcrSessionRef.current) {
            alienRegNumCropWidth = alienRegNumCropRect.width;
            alienRegNumCropHeight = alienRegNumCropRect.height;

            setOcrStepText("외국인등록번호 영역 유효성 검사 중...");
            const validation = await checkCropVisibilityAndVariation(alienRegNumCropBlob, alienRegNumCropRect);
            if (!validation.isValid) {
              alienRegNumCropError = validation.error || "외국인등록번호 이미지 유효성 검사 실패";
            } else {
              setOcrStepText("외국인등록번호 다각도 OCR 분석 중...");
              try {
                const { grayscale, highContrast, binary } = await createOcrCandidates(alienRegNumCropBlob);

                // Create and track object URLs for the previews
                const grayscaleUrl = URL.createObjectURL(grayscale);
                const highContrastUrl = URL.createObjectURL(highContrast);
                const binaryUrl = URL.createObjectURL(binary);
                fieldPreviewUrlsRef.current.push(grayscaleUrl, highContrastUrl, binaryUrl);

                const regNumEngSession = new OcrSession();
                try {
                  await regNumEngSession.init("eng");
                  await regNumEngSession.setParameters({
                    tessedit_pageseg_mode: "7",
                    tessedit_char_whitelist: "0123456789-"
                  });

                  // Candidate 1: Grayscale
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

                  // Candidate 2: High Contrast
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

                  // Candidate 3: Binary Threshold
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

          const validateAndFormatIssueDateCandidate = (rawText: string): { isValid: boolean; parsedValue: string } => {
            const parsed = parseIssueDate(rawText);
            return {
              isValid: parsed !== "",
              parsedValue: parsed
            };
          };

          // Run the robust search-region tolerant OCR for issueDate
          let issueDateResults: { name: string; label: string; rawText: string; confidence: number; parsedValue: string; isValid: boolean; previewUrl?: string }[] = [];
          let issueDateCropError: string | null = null;
          let issueDateCropWidth = 0;
          let issueDateCropHeight = 0;
          let padX = 0;
          let padY = 0;
          let padW = 0;
          let padH = 0;
          let tightX = 0;
          let tightY = 0;
          let tightW = 0;
          let tightH = 0;
          let tightCropPreviewUrl = "";
          let tightOriginalColorUrl = "";
          let darkNeutralInkMaskUrl = "";

          let robustOcrRes: any = null;

          if (issueDateCropBlob && issueDateCropRect && sessionId === currentOcrSessionRef.current) {
            issueDateCropWidth = issueDateCropRect.width;
            issueDateCropHeight = issueDateCropRect.height;

            setOcrStepText("발급일자 고도화 검색 및 다각도 OCR 분석 중...");
            try {
              robustOcrRes = await runRobustIssueDateOcr(
                latestFrontPrep,
                issueDateCropRect,
                preparedWidth,
                preparedHeight,
                sessionId,
                currentOcrSessionRef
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

          if (sessionId !== currentOcrSessionRef.current) return;

          // Run the 4 candidates for nationality if we have the blob and it is valid
          let nationalityResults: { name: string; label: string; rawText: string; confidence: number; parsedValue: string; previewUrl?: string; error?: string }[] = [];
          let nationalityCropError: string | null = null;
          let nationalityCropWidth = 0;
          let nationalityCropHeight = 0;

          if (nationalityCropBlob && nationalityCropRect && sessionId === currentOcrSessionRef.current) {
            nationalityCropWidth = nationalityCropRect.width;
            nationalityCropHeight = nationalityCropRect.height;

            setOcrStepText("국적 영역 유효성 검사 중...");
            const validation = await checkCropVisibilityAndVariation(nationalityCropBlob, nationalityCropRect);
            if (!validation.isValid) {
              nationalityCropError = validation.error || "국적 이미지 유효성 검사 실패";
            } else {
              setOcrStepText("국적 다각도 OCR 분석 중...");
              try {
                // Generate candidates
                const grayscale = await createHighContrastGrayscaleNationalityCandidate(nationalityCropBlob);
                const redChannel = await createRedChannelNationalityCandidate(nationalityCropBlob);
                const greenChannel = await createGreenChannelNationalityCandidate(nationalityCropBlob);
                const originalColor = await createOriginalColorNationalityCandidate(nationalityCropBlob);

                // Create and track object URLs for the previews
                const grayscaleUrl = URL.createObjectURL(grayscale);
                const redUrl = URL.createObjectURL(redChannel);
                const greenUrl = URL.createObjectURL(greenChannel);
                const originalUrl = URL.createObjectURL(originalColor);
                fieldPreviewUrlsRef.current.push(grayscaleUrl, redUrl, greenUrl, originalUrl);

                // Initialize eng session
                const nationalityEngSession = new OcrSession();
                try {
                  await nationalityEngSession.init("eng");

                  // Helper function to process each candidate
                  const processCandidate = async (blob: Blob, name: string, label: string, previewUrl: string) => {
                    let text = "";
                    let conf = 0;
                    try {
                      // Reset parameters before recognition
                      await nationalityEngSession.setParameters({
                        tessedit_pageseg_mode: "7",
                        tessedit_char_whitelist: "ABCDEFGHIJKLMNOPQRSTUVWXYZ "
                      });
                      const res = await nationalityEngSession.recognizeWithConfidence(blob);
                      text = res.text.trim();
                      conf = res.confidence;
                    } catch (e: any) {
                      console.error(`Candidate ${label} recognition failed:`, e);
                    }

                    // Normalize to uppercase English letters with single spaces
                    const normalized = text
                      .toUpperCase()
                      .replace(/[^A-Z\s]/g, " ")
                      .replace(/\s+/g, " ")
                      .trim();

                    nationalityResults.push({
                      name,
                      label,
                      rawText: text,
                      confidence: conf,
                      parsedValue: normalized,
                      previewUrl
                    });
                  };

                  // Run 4 candidates
                  // Candidate 1: 4x original color + light sharpening
                  await processCandidate(originalColor, "candidate_original_color", "4x original color + light sharpening", originalUrl);

                  // Candidate 2: 4x red channel + CLAHE
                  await processCandidate(redChannel, "candidate_red_channel", "4x red channel + CLAHE", redUrl);

                  // Candidate 3: 4x green channel + CLAHE
                  await processCandidate(greenChannel, "candidate_green_channel", "4x green channel + CLAHE", greenUrl);

                  // Candidate 4: 4x high-contrast grayscale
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

          // Select the best alienRegistrationNumber candidate: first valid, otherwise highest confidence
          const validRegNumCandidates = alienRegNumResults.filter(c => c.isValid);
          let bestRegNumCandidate = null;
          let parsedRegNum = "";
          let regNumConf = 0;
          let rawRegNum = "";

          if (validRegNumCandidates.length > 0) {
            // First valid result in candidate order
            bestRegNumCandidate = validRegNumCandidates[0];
            parsedRegNum = bestRegNumCandidate.parsedValue;
            regNumConf = bestRegNumCandidate.confidence;
            rawRegNum = bestRegNumCandidate.rawText;
          } else if (alienRegNumResults.length > 0) {
            // Otherwise, select the highest-confidence result
            let highestConfCandidate = alienRegNumResults[0];
            for (let i = 1; i < alienRegNumResults.length; i++) {
              if (alienRegNumResults[i].confidence > highestConfCandidate.confidence) {
                highestConfCandidate = alienRegNumResults[i];
              }
            }
            bestRegNumCandidate = highestConfCandidate;
            rawRegNum = bestRegNumCandidate.rawText;
            regNumConf = bestRegNumCandidate.confidence;
            parsedRegNum = ""; // Accept only a valid 13-digit registration number, so if invalid, empty
          }

          let regNumError = "";
          if (alienRegNumCropError) {
            regNumError = alienRegNumCropError;
          } else if (!parsedRegNum) {
            regNumError = "외국인등록번호 13자리를 감지하지 못했습니다.";
          }
          const regNumMeta = fieldCropMetadata["alienRegistrationNumber"];
          const regNumFailureReason = regNumMeta && !regNumMeta.isValid 
            ? regNumMeta.error 
            : (regNumError || null);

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

          // Find the first candidate that matches an administrator nationality entry
          let selectedCandidate = null;
          let matchedNat = null;
          let bestScore = 0;
          let secondBestScore = 0;
          let matchMethod = "None"; // "Exact" | "Fuzzy" | "None"
          let rejectionReason: string | null = null;
          let scoresList: { nat: any; maxScore: number; maxCand: any }[] = [];

          // 1. Try exact matching first across all candidates (using normalized A-Z values)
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

          // 2. If exact matching fails, perform fuzzy matching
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
                scoresList.push({
                  nat,
                  maxScore: maxScoreForThisNat,
                  maxCand: maxCandForThisNat
                });
              }
            }

            // Sort by score descending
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

          // 3. If exact and fuzzy failed, try ordered-character fallback
          if (matchMethod === "None" && nationalityResults.length > 0 && nationalities.length > 0) {
            let orderedScoresList: { nat: any; maxScore: number; maxCand: any; levSim: number }[] = [];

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
                orderedScoresList.push({
                  nat,
                  maxScore: maxLcsForThisNat,
                  maxCand: maxCandForThisNat,
                  levSim: maxLevForThisNat
                });
              }
            }

            // Sort by LCS similarity score descending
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
                rejectionReason = null; // Clear previous rejection reason since we succeeded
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

          // Compute LCS, Levenshtein, and Gap for diagnostics representation
          let finalLcsSimilarity = 0;
          let finalLevenshteinSimilarity = 0;
          let finalSecondBestGap = 0;

          if (matchedNat && selectedCandidate) {
            const normOcr = cleanNationalityString(selectedCandidate.rawText);
            const normAdmin = cleanNationalityString(matchedNat.englishName);
            finalLcsSimilarity = getLCSSimilarity(normOcr, normAdmin);
            finalLevenshteinSimilarity = getLevenshteinSimilarity(normOcr, normAdmin);
            finalSecondBestGap = bestScore - secondBestScore;
          } else {
            finalSecondBestGap = bestScore - secondBestScore;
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

          // Select the best statusOfStay candidate
          const validCandidates = statusOfStayResults.filter(c => c.parsedValue !== "");
          let bestCandidate = null;
          let parsedStatusOfStay = "";
          let statusOfStayConf = 0;
          let rawStatusOfStay = "";

          if (validCandidates.length > 0) {
            // Sort by confidence descending
            validCandidates.sort((a, b) => b.confidence - a.confidence);
            bestCandidate = validCandidates[0];
            parsedStatusOfStay = bestCandidate.parsedValue;
            statusOfStayConf = bestCandidate.confidence;
            rawStatusOfStay = bestCandidate.rawText;
          } else if (statusOfStayResults.length > 0) {
            // Fallback to the first candidate's raw text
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
            // Custom fields matching Read-only Diagnostics requirements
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

          // Select the best issueDate candidate: first valid, otherwise highest confidence
          const validIssueDateCandidates = issueDateResults.filter(c => c.isValid);
          let bestIssueDateCandidate = null;
          let parsedIssueDate = "";
          let issueDateConf = 0;
          let rawIssueDate = "";

          if (validIssueDateCandidates.length > 0) {
            // First valid result in candidate order
            bestIssueDateCandidate = validIssueDateCandidates[0];
            parsedIssueDate = bestIssueDateCandidate.parsedValue;
            issueDateConf = bestIssueDateCandidate.confidence;
            rawIssueDate = bestIssueDateCandidate.rawText;
          } else if (issueDateResults.length > 0) {
            // Otherwise, select the highest-confidence result
            let highestConfCandidate = issueDateResults[0];
            for (let i = 1; i < issueDateResults.length; i++) {
              if (issueDateResults[i].confidence > highestConfCandidate.confidence) {
                highestConfCandidate = issueDateResults[i];
              }
            }
            bestIssueDateCandidate = highestConfCandidate;
            rawIssueDate = bestIssueDateCandidate.rawText;
            issueDateConf = bestIssueDateCandidate.confidence;
            parsedIssueDate = ""; // Invalid date, must remain empty/unchanged
          }

          let issueDateError = "";
          if (issueDateCropError) {
            issueDateError = issueDateCropError;
          } else if (!parsedIssueDate) {
            issueDateError = "발급일자 날짜 형식(YYYY-MM-DD)을 인식하지 못했습니다.";
          }
          const issueDateMeta = fieldCropMetadata["issueDate"];
          const issueDateFailureReason = issueDateMeta && !issueDateMeta.isValid
            ? issueDateMeta.error
            : (issueDateError || null);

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
            paddedCropCoordinates: padW > 0 ? { x: padX, y: padY } : null,
            paddedCropDimensions: padW > 0 ? { width: padW, height: padH } : null,
            tightCropCoordinates: tightW > 0 ? { x: tightX, y: tightY } : null,
            tightCropDimensions: tightW > 0 ? { width: tightW, height: tightH } : null,
            tightCropPreviewUrl,
            tightOriginalColorUrl,
            darkNeutralInkMaskUrl,
            engineVersion: robustOcrRes?.diagnostics?.engineVersion || "issue-date-tight-first-v1",
            stage1Executed: robustOcrRes?.diagnostics?.stage1Executed || false,
            stage1CropRect: robustOcrRes?.diagnostics?.stage1CropRect || null,
            stage1RawCandidates: robustOcrRes?.diagnostics?.stage1RawCandidates || [],
            stage1ParsedCandidates: robustOcrRes?.diagnostics?.stage1ParsedCandidates || [],
            stage1SelectedCandidate: robustOcrRes?.diagnostics?.stage1SelectedCandidate || "None",
            stage1ReturnedEarly: robustOcrRes?.diagnostics?.stage1ReturnedEarly || false,
            stage2Executed: robustOcrRes?.diagnostics?.stage2Executed || false,
            finalSelectedStage: robustOcrRes?.diagnostics?.finalSelectedStage || "None",
            finalDate: robustOcrRes?.diagnostics?.finalDate || "",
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

          // Retain diagnostics
          setOcrDiagnostics(newDiagnostics);

          resultOcrData = {
            fullName: parsedFullName,
            birthDate: parsedRegNum ? (() => {
              const birthYYMMDD = parsedRegNum.slice(0, 6);
              const yy = parseInt(birthYYMMDD.slice(0, 2), 10);
              const mm = birthYYMMDD.slice(2, 4);
              const dd = birthYYMMDD.slice(4, 6);
              const currentYear = new Date().getFullYear();
              const currentYY = currentYear % 100;
              const century = (yy >= 0 && yy <= currentYY) ? 2000 : 1900;
              return `${century + yy}-${mm}-${dd}`;
            })() : "",
            nationality: parsedNationality,
            alienRegistrationNumber: parsedRegNum,
            gender: parsedGender,
            visaType: parsedStatusOfStay,
            cardIssueDate: parsedIssueDate,
            stayExpiryDate: ""
          };

          // Set recognition statuses
          const hasCriticalError = !parsedRegNum || !parsedFullName;
          if (hasCriticalError) {
            setFrontStatus("partial");
          } else {
            setFrontStatus("success");
          }

        } catch (err: any) {
          console.error("Field-specific local Tesseract run failed:", err);
          setFrontStatus("failed");
          throw err;
        }
      } else if (frontFile && !latestFrontPrep) {
        setFrontStatus("failed");
      }

      if (sessionId !== currentOcrSessionRef.current) return;
      
      let resultBackOcrData: any = null;
      if (backFile && latestBackPrep) {
        setBackStatus("recognizing");
        setOcrStepText("뒷면 문자 인식 중 (한국어+영어)...");
        setOcrProgressVal(80);
        const backResult = await processAlienCardBackOcr(latestBackPrep, (stepText, progressVal) => {
          if (sessionId === currentOcrSessionRef.current) {
            setOcrStepText(stepText);
            setOcrProgressVal(Math.min(95, Math.max(80, Math.round(progressVal * 100))));
          }
        });
        if (sessionId !== currentOcrSessionRef.current) return;
        
        if (backResult.ocrStatus === "failed") {
          setBackStatus("failed");
        } else if (backResult.ocrStatus === "needs_review") {
          setBackStatus("partial");
        } else {
          setBackStatus("success");
        }
        resultBackOcrData = backResult.ocrData;
      } else if (backFile && !latestBackPrep) {
        setBackStatus("failed");
      }

      // Populate editable fields with merge priority:
      // 1. user-edited non-empty review value
      // 2. recognized non-empty OCR value
      // 3. existing non-empty task/customer value
      // 4. empty
      setReviewedFields(prev => {
        const merged = { ...prev };
        const ocrName = resultOcrData?.fullName || "";
        const ocrBirth = resultOcrData?.birthDate || "";
        const finalOcrNat = resultOcrData?.nationality || "";
        const ocrRegNum = resultOcrData?.alienRegistrationNumber || "";
        const ocrVisa = resultOcrData?.visaType || "";
        const ocrExpiry = resultOcrData?.stayExpiryDate || "";

        const ocrGender = resultOcrData?.gender || "";
        const ocrIssue = resultOcrData?.cardIssueDate || "";

        const ocrStay = resultBackOcrData?.stayPeriodTable || [];
        const ocrAddress = resultBackOcrData?.addressHistoryTable || [];

        if (isRetry) {
          if (ocrName && (!userEditedKeys.customerName || prev.customerName === "")) merged.customerName = ocrName;
          if (ocrBirth && (!userEditedKeys.customerBirthDate || prev.customerBirthDate === "")) merged.customerBirthDate = ocrBirth;
          if (finalOcrNat && (!userEditedKeys.nationality || prev.nationality === "")) merged.nationality = finalOcrNat;
          if (ocrRegNum && (!userEditedKeys.registrationNumber || prev.registrationNumber === "")) merged.registrationNumber = ocrRegNum;
          if (ocrGender && (!userEditedKeys.gender || prev.gender === "")) merged.gender = ocrGender;
          if (ocrVisa && (!userEditedKeys.visaType || prev.visaType === "")) merged.visaType = ocrVisa;
          if (ocrIssue && (!userEditedKeys.issueDate || prev.issueDate === "")) merged.issueDate = ocrIssue;
          if (ocrExpiry && (!userEditedKeys.stayEndDate || prev.stayEndDate === "")) merged.stayEndDate = ocrExpiry;
        } else {
          merged.customerName = (!userEditedKeys.customerName || prev.customerName === "") ? (ocrName || existingValues?.customerName || "") : prev.customerName;
          merged.customerBirthDate = (!userEditedKeys.customerBirthDate || prev.customerBirthDate === "") ? (ocrBirth || existingValues?.customerBirthDate || "") : prev.customerBirthDate;
          merged.nationality = (!userEditedKeys.nationality || prev.nationality === "") ? (finalOcrNat || existingValues?.nationality || "") : prev.nationality;
          merged.registrationNumber = (!userEditedKeys.registrationNumber || prev.registrationNumber === "") ? (ocrRegNum || existingValues?.registrationNumber || "") : prev.registrationNumber;
          merged.gender = (!userEditedKeys.gender || prev.gender === "") ? (ocrGender || existingValues?.gender || "") : prev.gender;
          merged.visaType = (!userEditedKeys.visaType || prev.visaType === "") ? (ocrVisa || existingValues?.visaType || "") : prev.visaType;
          merged.issueDate = (!userEditedKeys.issueDate || prev.issueDate === "") ? (ocrIssue || existingValues?.issueDate || "") : prev.issueDate;
          merged.stayEndDate = (!userEditedKeys.stayEndDate || prev.stayEndDate === "") ? (ocrExpiry || existingValues?.stayEndDate || "") : prev.stayEndDate;
        }
        
        // Merge tables: prefer user edits, then OCR, then existing
        if (isRetry) {
          if (ocrStay.length > 0 && (!userEditedKeys.stayPeriodTable || prev.stayPeriodTable.length === 0)) merged.stayPeriodTable = ocrStay;
          if (ocrAddress.length > 0 && (!userEditedKeys.addressHistoryTable || prev.addressHistoryTable.length === 0)) merged.addressHistoryTable = ocrAddress;
        } else {
          merged.stayPeriodTable = (!userEditedKeys.stayPeriodTable || prev.stayPeriodTable.length === 0) ? (ocrStay.length > 0 ? ocrStay : (existingValues?.stayPeriodTable || [])) : prev.stayPeriodTable;
          merged.addressHistoryTable = (!userEditedKeys.addressHistoryTable || prev.addressHistoryTable.length === 0) ? (ocrAddress.length > 0 ? ocrAddress : (existingValues?.addressHistoryTable || [])) : prev.addressHistoryTable;
        }
        return merged;
      });

      setPrepOcrState("success");
      setStep("review");
    } catch (err: any) {
      console.error("Local OCR processing failed:", err);
      if (sessionId === currentOcrSessionRef.current) {
        setFrontStatus("failed");
        if (backFile) {
          setBackStatus("failed");
        }
        setPrepOcrState("error");
        setPrepOcrError(err?.message || "텍스트 인식 실패");
        alert("인식 중 오류가 발생했습니다:\n" + (err?.message || "알 수 없는 오류"));
        setStep("selection");
      }
    } finally {
      if (sessionId === currentOcrSessionRef.current) {
        setIsLocalOcrRunning(false);
      }
    }
  };

  const handleSingleFileChange = (file: File) => {
    setFrontFile(file);
    setFrontStatus("not_started");
    if (file.type.startsWith("image/")) {
      setFrontPreview(URL.createObjectURL(file));
    } else {
      setFrontPreview("");
    }
    setReviewedFields({
      customerName: "",
      customerBirthDate: "",
      nationality: "",
      registrationNumber: "",
      gender: "",
      visaType: "",
      issueDate: "",
      stayStartDate: "",
      stayEndDate: "",
      customerAddress: "",
      stayPeriodTable: [],
      addressHistoryTable: [],
    });
    setUserEditedKeys({});

    // 자동 AI OCR 즉시 실행
    setTimeout(() => {
      runFastGeminiOcrPipeline(file);
    }, 100);
  };

  const runFastGeminiOcrPipeline = async (overrideFile?: File) => {
    const primaryFile = overrideFile || frontFile;
    const secondaryFile = overrideFile ? null : backFile;
    if (!primaryFile && !secondaryFile) return;

    setIsLocalOcrRunning(true);
    setOcrStepText("💡등록증 분석 중..");
    setOcrProgressVal(5);
    incrementTodayOcrCount();

    let progressInterval: any = null;

    try {
      let currentProgress = 5;
      progressInterval = setInterval(() => {
        if (currentProgress < 95) {
          const stepSize = currentProgress < 50 ? 6 : currentProgress < 80 ? 3 : 1;
          currentProgress = Math.min(95, currentProgress + stepSize);
          setOcrProgressVal(currentProgress);
        }
      }, 150);

      const compressAndOptimizeDataUrl = (dataUrl: string, maxDim = 1600, quality = 0.85): Promise<string> => {
        return new Promise((resolve) => {
          try {
            const img = new Image();
            img.onload = () => {
              let width = img.width;
              let height = img.height;
              if (width > maxDim || height > maxDim) {
                if (width > height) {
                  height = Math.round((height * maxDim) / width);
                  width = maxDim;
                } else {
                  width = Math.round((width * maxDim) / height);
                  height = maxDim;
                }
              }
              const canvas = document.createElement("canvas");
              canvas.width = width;
              canvas.height = height;
              const ctx = canvas.getContext("2d");
              if (!ctx) { resolve(dataUrl); return; }
              ctx.drawImage(img, 0, 0, width, height);
              resolve(canvas.toDataURL("image/jpeg", quality));
            };
            img.onerror = () => resolve(dataUrl);
            img.src = dataUrl;
          } catch (e) {
            resolve(dataUrl);
          }
        });
      };

      const convertFileToDataUrl = async (file: File, page: number): Promise<string> => {
        let baseDataUrl = "";
        if (file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")) {
          const { blob } = await renderPdfPageToBlob(file, page);
          baseDataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result as string);
            reader.onerror = reject;
            reader.readAsDataURL(blob);
          });
        } else {
          baseDataUrl = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result as string);
            reader.onerror = reject;
            reader.readAsDataURL(file);
          });
        }
        return await compressAndOptimizeDataUrl(baseDataUrl, 1200, 0.80);
      };

      const createRotatedDataUrl = (dataUrl: string, degrees: number): Promise<string> => {
        return new Promise((resolve) => {
          try {
            const img = new Image();
            img.onload = () => {
              const canvas = document.createElement("canvas");
              if (degrees === 90 || degrees === 270) {
                canvas.width = img.height;
                canvas.height = img.width;
              } else {
                canvas.width = img.width;
                canvas.height = img.height;
              }
              const ctx = canvas.getContext("2d");
              if (!ctx) { resolve(dataUrl); return; }
              ctx.translate(canvas.width / 2, canvas.height / 2);
              ctx.rotate((degrees * Math.PI) / 180);
              ctx.drawImage(img, -img.width / 2, -img.height / 2);
              resolve(canvas.toDataURL("image/jpeg", 0.80));
            };
            img.onerror = () => resolve(dataUrl);
            img.src = dataUrl;
          } catch (e) {
            resolve(dataUrl);
          }
        });
      };

      const rawFrontDataUrl = primaryFile ? await convertFileToDataUrl(primaryFile, frontPdfPage) : null;
      const rawBackDataUrl = secondaryFile ? await convertFileToDataUrl(secondaryFile, backPdfPage) : null;

      // Apply rotation if user selected a rotation angle
      const frontDataUrl = (rawFrontDataUrl && frontRotation !== 0) ? await createRotatedDataUrl(rawFrontDataUrl, frontRotation) : rawFrontDataUrl;
      const frontDataUrlRotated = null; // Removed always-rotated 270 deg version to double the API performance
      const backDataUrl = (rawBackDataUrl && backRotation !== 0) ? await createRotatedDataUrl(rawBackDataUrl, backRotation) : rawBackDataUrl;
      const backDataUrlRotated = null; // Removed always-rotated 270 deg version to double the API performance

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 45000);

      let res: Response;
      try {
        res = await fetch("/api/ocr", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "CARD",
            frontDataUrl,
            frontDataUrlRotated,
            backDataUrl,
            backDataUrlRotated,
            cardType,
          }),
          signal: controller.signal,
        });
      } catch (fetchErr: any) {
        clearTimeout(timeoutId);
        if (fetchErr?.name === "AbortError") {
          throw new Error("서버 응답 시간(45초)이 초과되었습니다. 다시 시도해 주세요.");
        }
        throw fetchErr;
      }
      clearTimeout(timeoutId);

      const data = await res.json();
      if (!data.success) {
        throw new Error(data.error || "초고속 OCR 처리 실패");
      }

      const result = data.data || {};

      let cleanRegNum = (result.registrationNumber || "").replace(/[^0-9A-Za-z-]/g, "").toUpperCase();
      if (/^\d{13}$/.test(cleanRegNum)) {
        cleanRegNum = `${cleanRegNum.slice(0, 6)}-${cleanRegNum.slice(6)}`;
      }

      let cleanBirth = (result.birthDate || "").replace(/[^0-9.-]/g, "").replace(/\./g, "-");
      if (/^\d{8}$/.test(cleanBirth)) {
        cleanBirth = `${cleanBirth.slice(0, 4)}-${cleanBirth.slice(4, 6)}-${cleanBirth.slice(6, 8)}`;
      } else if (/^\d{6}$/.test(cleanBirth)) {
        const yy = parseInt(cleanBirth.slice(0, 2), 10);
        const currentYear = new Date().getFullYear();
        const currentYY = currentYear % 100;
        const century = (yy >= 0 && yy <= currentYY) ? "20" : "19";
        cleanBirth = `${century}${cleanBirth.slice(0, 2)}-${cleanBirth.slice(2, 4)}-${cleanBirth.slice(4, 6)}`;
      } else if (!cleanBirth && /^\d{6}-\d{7}$/.test(cleanRegNum)) {
        const yymmdd = cleanRegNum.slice(0, 6);
        const yy = parseInt(yymmdd.slice(0, 2), 10);
        const mm = yymmdd.slice(2, 4);
        const dd = yymmdd.slice(4, 6);
        const currentYear = new Date().getFullYear();
        const currentYY = currentYear % 100;
        const century = (yy >= 0 && yy <= currentYY) ? "20" : "19";
        cleanBirth = `${century}${yymmdd.slice(0, 2)}-${mm}-${dd}`;
      }

      let genderVal = result.gender || "";
      if (genderVal === "M" || genderVal === "남") genderVal = "남성";
      else if (genderVal === "F" || genderVal === "여") genderVal = "여성";

      const normalizedStay = normalizeStringArray(result.stayPeriodTable);
      const normalizedAddr = normalizeStringArray(result.addressHistoryTable);

      setReviewedFields((prev) => ({
        ...prev,
        customerName: result.fullName || prev.customerName || "",
        customerNameKor: result.fullNameKor || prev.customerNameKor || "",
        customerBirthDate: cleanBirth || prev.customerBirthDate || "",
        nationality: result.nationality || prev.nationality || "",
        registrationNumber: cleanRegNum || prev.registrationNumber || "",
        gender: genderVal || prev.gender || "",
        visaType: result.visaType || prev.visaType || "",
        issueDate: (result.issueDate || "").replace(/\./g, "-") || prev.issueDate || "",
        stayEndDate: (result.stayExpiryDate || result.stayEndDate || "").replace(/\./g, "-") || prev.stayEndDate || "",
        stayPeriodTable: normalizedStay.length > 0 ? normalizedStay : prev.stayPeriodTable,
        addressHistoryTable: normalizedAddr.length > 0 ? normalizedAddr : prev.addressHistoryTable,
      }));

      const hasFrontData = !!(result.hasFront || result.fullName || result.registrationNumber || result.visaType);
      const hasBackData = !!(result.hasBack || result.stayEndDate || (result.stayPeriodTable && result.stayPeriodTable.length > 0) || (result.addressHistoryTable && result.addressHistoryTable.length > 0));

      if (frontFile || hasFrontData) setFrontStatus("success");
      if (backFile || hasBackData) setBackStatus("success");

      if (progressInterval) clearInterval(progressInterval);
      setOcrProgressVal(100);
      setStep("review");
    } catch (err: any) {
      if (progressInterval) clearInterval(progressInterval);
      console.warn("Fast Gemini Card OCR error:", err);
      alert("AI 신분증 분석 중 오류가 발생했습니다: " + (err?.message || "서버 응답 오류"));
    } finally {
      if (progressInterval) clearInterval(progressInterval);
      setIsLocalOcrRunning(false);
    }
  };

  const resolveFileToSave = async (side: "front" | "back"): Promise<File | null> => {
    const file = side === "front" ? frontFile : backFile;
    if (!file) return null;
    let preparedFile = side === "front" ? frontPreparedFile : backPreparedFile;
    if (!preparedFile) {
      const activePromise = side === "front" ? frontPrepPromiseRef.current : backPrepPromiseRef.current;
      if (activePromise) {
        preparedFile = await activePromise;
      }
    }
    if (!preparedFile) throw new Error("등록증 영역 처리가 완료되지 않았습니다.");
    return preparedFile;
  };

  const handleSelectionSave = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      const resolvedFront = await resolveFileToSave("front");
      const resolvedBack = await resolveFileToSave("back");

      if (!resolvedFront && !resolvedBack) {
        throw new Error("저장할 파일이 없습니다.");
      }

      const finalFile = await composeA4(resolvedFront, resolvedBack);
      const success = await onSave(cardType, finalFile, null, false, null);
      if (success) {
        setHasSaved(true);
        requestClose("save_success");
      }
    } catch (err: any) {
      console.error(err);
      alert(err.message || "PDF 페이지를 PNG로 변환하지 못했습니다.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReviewSave = async () => {
    if (isSubmitting) return;
    setIsSubmitting(true);
    try {
      const resolvedFront = await resolveFileToSave("front");
      const resolvedBack = await resolveFileToSave("back");

      if (!resolvedFront && !resolvedBack) {
        throw new Error("저장할 파일이 없습니다.");
      }

      const finalFile = await composeA4(resolvedFront, resolvedBack);
      const success = await onSave(cardType, finalFile, null, true, reviewedFields);
      if (success) {
        setHasSaved(true);
        requestClose("save_success");
      }
    } catch (err: any) {
      console.error(err);
      alert(err.message || "PDF 페이지를 PNG로 변환하지 못했습니다.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCornerDragStart = (idx: number, e: React.MouseEvent | React.TouchEvent) => {
    e.preventDefault();
    e.stopPropagation();
    
    const clientX = "touches" in e ? e.touches[0].clientX : e.clientX;
    const clientY = "touches" in e ? e.touches[0].clientY : e.clientY;
    
    dragStartRef.current = {
      x: clientX,
      y: clientY,
      time: Date.now()
    };
    
    if (activeCornerIdx === idx) {
      setActiveCornerIdx(null);
      dragStartRef.current = null;
    } else {
      setActiveCornerIdx(idx);
    }
  };

  useEffect(() => {
    if (activeCornerIdx === null) return;
    
    const handleMove = (e: MouseEvent | TouchEvent) => {
      const container = containerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      
      const clientX = "touches" in e ? e.touches[0].clientX : (e as MouseEvent).clientX;
      const clientY = "touches" in e ? e.touches[0].clientY : (e as MouseEvent).clientY;
      
      let newX = (clientX - rect.left) / rect.width;
      let newY = (clientY - rect.top) / rect.height;
      
      newX = Math.max(0, Math.min(1, newX));
      newY = Math.max(0, Math.min(1, newY));
      
      setManualCorners(prev => {
        const next = [...prev];
        next[activeCornerIdx] = { x: newX, y: newY };
        return next;
      });
    };
    
    const handleRelease = (e: MouseEvent | TouchEvent) => {
      const start = dragStartRef.current;
      if (start) {
        const clientX = "touches" in e ? (e.changedTouches && e.changedTouches.length > 0 ? e.changedTouches[0].clientX : start.x) : (e as MouseEvent).clientX;
        const clientY = "touches" in e ? (e.changedTouches && e.changedTouches.length > 0 ? e.changedTouches[0].clientY : start.y) : (e as MouseEvent).clientY;
        
        const dist = Math.hypot(clientX - start.x, clientY - start.y);
        const duration = Date.now() - start.time;
        
        if (dist > 6 || duration > 250) {
          setActiveCornerIdx(null);
          dragStartRef.current = null;
        }
      }
    };
    
    window.addEventListener("mousemove", handleMove);
    window.addEventListener("touchmove", handleMove, { passive: false });
    window.addEventListener("mouseup", handleRelease);
    window.addEventListener("touchend", handleRelease);
    
    return () => {
      window.removeEventListener("mousemove", handleMove);
      window.removeEventListener("touchmove", handleMove);
      window.removeEventListener("mouseup", handleRelease);
      window.removeEventListener("touchend", handleRelease);
    };
  }, [activeCornerIdx]);

  useEffect(() => {
    if (!manualCorrectionState) {
      setActiveCornerIdx(null);
    }
  }, [manualCorrectionState]);

  const handleContainerPointerDown = (e: React.MouseEvent | React.TouchEvent) => {
    if (activeCornerIdx !== null) {
      const container = containerRef.current;
      if (container) {
        const rect = container.getBoundingClientRect();
        const clientX = "touches" in e ? e.touches[0].clientX : e.clientX;
        const clientY = "touches" in e ? e.touches[0].clientY : e.clientY;
        
        let newX = (clientX - rect.left) / rect.width;
        let newY = (clientY - rect.top) / rect.height;
        newX = Math.max(0, Math.min(1, newX));
        newY = Math.max(0, Math.min(1, newY));
        
        setManualCorners(prev => {
          const next = [...prev];
          next[activeCornerIdx] = { x: newX, y: newY };
          return next;
        });
      }
      setActiveCornerIdx(null);
      dragStartRef.current = null;
    }
  };

  const handleApplyManualCorrection = async () => {
    if (!manualCorrectionState) return;
    const { side, originalBlob, baseName } = manualCorrectionState;
    
    setIsLocalOcrRunning(true);
    setOcrStepText("수동 원근 보정 적용 중...");
    setOcrProgressVal(30);

    try {
      const perspectiveResult = await applyManualPerspectiveCorrection(originalBlob, manualCorners);
      setOcrProgressVal(70);
      if (perspectiveResult.status === 'corrected' && perspectiveResult.rectifiedBlob) {
        let finalBlob = perspectiveResult.rectifiedBlob;
        finalBlob = await normalizeResidenceCardDimensions(finalBlob, side);
        setOcrProgressVal(90);
        
        const createdUrl = URL.createObjectURL(finalBlob);
        if (side === "front") {
          if (frontPreview) {
            try { URL.revokeObjectURL(frontPreview); } catch (e) {}
          }
          setFrontPreview(createdUrl);
          setFrontPreparedFile(new File([finalBlob], `${baseName}_cropped.png`, { type: "image/png" }));
          setFrontCropStatus("success");
          setFrontPdfError(null);
          setFrontStatus("not_started");
        } else {
          if (backPreview) {
            try { URL.revokeObjectURL(backPreview); } catch (e) {}
          }
          setBackPreview(createdUrl);
          setBackPreparedFile(new File([finalBlob], `${baseName}_cropped.png`, { type: "image/png" }));
          setBackCropStatus("success");
          setBackPdfError(null);
          setBackStatus("not_started");
        }
        setManualCorrectionState(null);
      } else {
        throw new Error(perspectiveResult.reason || "원근 변환을 수행하지 못했습니다.");
      }
    } catch (err: any) {
      console.error("Failed to apply manual correction:", err);
      alert("수동 보정 적용 중 오류가 발생했습니다: " + err.message);
    } finally {
      setIsLocalOcrRunning(false);
    }
  };

  const handleFieldChange = (key: keyof OcrReviewFields, value: string) => {
    setReviewedFields(prev => ({ ...prev, [key]: value }));
    setUserEditedKeys(prev => ({ ...prev, [key]: true }));
  };

  const getFrontStatusLabel = () => {
    if (!frontFile) return "파일 없음";
    if (frontStatus === "not_started") return "인식 대기 중";
    if (frontStatus === "preparing") return "준비 중...";
    if (frontStatus === "recognizing") return "인식 중...";
    if (frontStatus === "success" || frontStatus === "recognition_success") return "인식 성공";
    if (frontStatus === "partial" || frontStatus === "recognition_partial") return "일부 항목 확인 필요";
    if (frontStatus === "failed" || frontStatus === "recognition_failed") return "인식 실패";
    if (frontStatus === "skipped" || frontStatus === "recognition_skipped") return "인식 안 함";
    return "인식 기능 준비 중";
  };

  const getBackStatusLabel = () => {
    if (!backFile) return "파일 없음";
    if (backStatus === "not_started") return "인식 대기 중";
    if (backStatus === "preparing") return "준비 중...";
    if (backStatus === "recognizing") return "인식 중...";
    if (backStatus === "success" || backStatus === "recognition_success") return "인식 성공";
    if (backStatus === "partial" || backStatus === "recognition_partial") return "일부 항목 확인 필요";
    if (backStatus === "failed" || backStatus === "recognition_failed") return "인식 실패";
    if (backStatus === "skipped" || backStatus === "recognition_skipped") return "인식 안 함";
    return "인식 기능 준비 중";
  };

  const getFieldWarning = (key: keyof OcrReviewFields, value: string | undefined): string | null => {
    const val = value || "";
    if (!val || val.trim() === "") {
      if (key === "customerAddress" || key === "stayStartDate" || key === "customerNameKor") {
        return null;
      }
      return "필수 입력 항목입니다.";
    }
    if (key === "customerBirthDate") {
      const cleanBirth = value.replace(/[^0-9]/g, "");
      if (cleanBirth.length !== 6 && cleanBirth.length !== 8) {
        return "생년월일 형식이 올바르지 않습니다 (예: 900101 또는 1990-01-01).";
      }
    }
    if (key === "registrationNumber") {
      const cleanReg = value.replace(/[^0-9]/g, "");
      if (cleanReg.length !== 13) {
        return "외국인등록번호는 13자리 숫자여야 합니다.";
      }
    }
    if (key === "nationality") {
      if (value.length !== 3 || !/^[A-Z]{3}$/.test(value)) {
        return "국적 코드는 3자리 영문 대문자여야 합니다 (예: CHN, VNM).";
      }
    }
    if (key === "stayEndDate") {
      const cleanDate = value.replace(/[^0-9]/g, "");
      if (cleanDate.length !== 8) {
        return "만료일 형식이 올바르지 않습니다 (예: 2025-12-31).";
      }
    }
    return null;
  };

  const renderFileSlot = (
    side: "front" | "back",
    file: File | null,
    setFile: (f: File | null) => void,
    inputRef: React.RefObject<HTMLInputElement | null>,
    status: ArcStatus,
    setStatus: (s: ArcStatus) => void
  ) => {
    const sideLabel = side === "front" ? "앞면" : "뒷면";
    const selectFile = (e: React.ChangeEvent<HTMLInputElement>) => {
      if (prepOcrState === "preparing" || prepOcrState === "recognizing") return;
      const selected = e.target.files?.[0];
      if (selected) {
        setFile(selected);
        setStatus("not_started");
        if (side === "front") {
          setFrontPdfPage(1);
          setFrontPdfPageCount(0);
          setFrontPdfError(null);
          setFrontPdfLoading(false);
          setFrontPreparedFile(null);
          setReviewedFields(prev => ({
            ...prev,
            customerName: "",
            customerBirthDate: "",
            nationality: "",
            registrationNumber: "",
            gender: "",
        visaType: "",
        issueDate: "",
        stayEndDate: "",
        stayPeriodTable: [],
        addressHistoryTable: [],
          }));
          setUserEditedKeys({});
        } else {
          setBackPdfPage(1);
          setBackPdfPageCount(0);
          setBackPdfError(null);
          setBackPdfLoading(false);
          setBackPreparedFile(null);
        }
      }
      if (inputRef.current) {
        inputRef.current.value = "";
      }
    };

    const handleClear = (e: React.MouseEvent) => {
      e.stopPropagation();
      if (prepOcrState === "preparing" || prepOcrState === "recognizing") return;
      setFile(null);
      setStatus("idle");
      if (side === "front") {
        setFrontPdfPage(1);
        setFrontPdfPageCount(0);
        setFrontPdfError(null);
        setFrontPdfLoading(false);
        setFrontPreparedFile(null);
        setReviewedFields(prev => ({
          ...prev,
          customerName: "",
          customerBirthDate: "",
          nationality: "",
          registrationNumber: "",
          gender: "",
        visaType: "",
        issueDate: "",
        stayEndDate: "",
        stayPeriodTable: [],
        addressHistoryTable: [],
        }));
        setUserEditedKeys({});
      } else {
        setBackPdfPage(1);
        setBackPdfPageCount(0);
        setBackPdfError(null);
        setBackPdfLoading(false);
        setBackPreparedFile(null);
      }
    };

    const triggerSelect = () => {
      if (prepOcrState === "preparing" || prepOcrState === "recognizing") return;
      if (status !== 'uploading' && status !== 'recognizing') {
        inputRef.current?.click();
      }
    };

    const handleDragOver = (e: React.DragEvent) => {
      e.preventDefault();
    };

    const handleDrop = (e: React.DragEvent) => {
      e.preventDefault();
      if (prepOcrState === "preparing" || prepOcrState === "recognizing") return;
      if (status === 'uploading' || status === 'recognizing') return;
      const droppedFile = e.dataTransfer.files?.[0];
      if (droppedFile) {
        setFile(droppedFile);
        setStatus("not_started");
        if (side === "front") {
          setFrontPdfPage(1);
          setFrontPdfPageCount(0);
          setFrontPdfError(null);
          setFrontPdfLoading(false);
          setFrontPreparedFile(null);
          setReviewedFields(prev => ({
            ...prev,
            customerName: "",
            customerBirthDate: "",
            nationality: "",
            registrationNumber: "",
            gender: "",
        visaType: "",
        issueDate: "",
        stayEndDate: "",
        stayPeriodTable: [],
        addressHistoryTable: [],
          }));
          setUserEditedKeys({});
        } else {
          setBackPdfPage(1);
          setBackPdfPageCount(0);
          setBackPdfError(null);
          setBackPdfLoading(false);
          setBackPreparedFile(null);
        }
      }
    };

    return (
      <div className="flex flex-col h-full border border-neutral-200 dark:border-neutral-800 rounded-2xl p-4 bg-white dark:bg-neutral-900 shadow-sm">
        <span className="text-xs font-bold text-neutral-500 dark:text-neutral-400 mb-2 uppercase tracking-wide">
          등록증 {sideLabel}
        </span>
        <input
          type="file"
          ref={inputRef}
          onChange={selectFile}
          accept="image/*,application/pdf"
          className="hidden"
        />

        {file ? (
          <div className="flex-1 flex flex-col justify-between border border-neutral-200 dark:border-neutral-700 rounded-xl p-4 bg-neutral-50/50 dark:bg-neutral-800/30">
            <div className="flex items-start gap-3">
              <div className="p-2 bg-neutral-100 dark:bg-neutral-800 rounded-lg shrink-0">
                <FileText className="w-5 h-5 text-neutral-500" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-neutral-800 dark:text-neutral-200 truncate flex items-center gap-1.5" title={file.name}>
                  {file.name}
                  {(file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")) && (
                    <span className="px-1 py-0.5 text-[9px] font-bold text-rose-600 bg-rose-100 dark:text-rose-400 dark:bg-rose-950/40 rounded shrink-0">
                      PDF
                    </span>
                  )}
                </p>
                <p className="text-xs text-neutral-400 dark:text-neutral-500 mt-0.5">
                  {(file.size / 1024).toFixed(1)} KB
                  {(file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")) && (
                    ` · ${(side === "front" ? frontPdfPage : backPdfPage)} / ${(side === "front" ? frontPdfPageCount : backPdfPageCount)} 페이지`
                  )}
                </p>
              </div>
            </div>

            {/* Render PDF page selector if PDF page count > 1 */}
            {(file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")) && (side === "front" ? frontPdfPageCount : backPdfPageCount) > 1 && (
              <div className="mt-3 flex items-center gap-2 bg-neutral-100/60 dark:bg-neutral-800/60 p-2 rounded-lg">
                <label htmlFor={`${side}-pdf-page`} className="text-xs font-semibold text-neutral-600 dark:text-neutral-400">
                  인식할 페이지
                </label>
                <select
                  id={`${side}-pdf-page`}
                  value={side === "front" ? frontPdfPage : backPdfPage}
                  onChange={(e) => {
                    const val = parseInt(e.target.value, 10);
                    if (side === "front") {
                      setFrontPdfPage(val);
                      setFrontStatus("not_started");
                      setReviewedFields(prev => ({
                        ...prev,
                        customerName: "",
                        customerBirthDate: "",
                        nationality: "",
                        registrationNumber: "",
                        gender: "",
        visaType: "",
        issueDate: "",
        stayEndDate: "",
        stayPeriodTable: [],
        addressHistoryTable: [],
                      }));
                      setUserEditedKeys({});
                    } else {
                      setBackPdfPage(val);
                      setBackStatus("not_started");
                    }
                  }}
                  className="text-xs font-semibold text-neutral-800 dark:text-neutral-200 bg-white dark:bg-neutral-700 border border-neutral-300 dark:border-neutral-600 rounded px-2 py-1 outline-none animate-none"
                >
                  {Array.from({ length: side === "front" ? frontPdfPageCount : backPdfPageCount }, (_, i) => (
                    <option key={i + 1} value={i + 1}>
                      {i + 1} 페이지
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Status Display */}
            <div className="mt-4 py-2 border-t border-neutral-100 dark:border-neutral-800/60 flex flex-col gap-1.5">
              {(side === "front" ? frontPdfLoading : backPdfLoading) && (
                <div className="flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/20 px-2 py-1 rounded">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  PDF 페이지를 준비하고 있습니다.
                </div>
              )}
              {!(side === "front" ? frontPdfLoading : backPdfLoading) && (side === "front" ? frontPdfError : backPdfError) && (
                <div className="flex items-center gap-1.5 text-xs font-medium text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/20 px-2 py-1 rounded">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 animate-none" />
                  PDF 페이지를 불러오지 못했습니다.
                </div>
              )}
              {!(side === "front" ? frontPdfLoading : backPdfLoading) && !(side === "front" ? frontPdfError : backPdfError) && (
                <>
                  {(status === "selected" || status === "not_started") && (
                    <div className="flex items-center gap-1.5 text-xs font-medium text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/20 px-2 py-1 rounded">
                      <div className="w-1.5 h-1.5 bg-amber-500 rounded-full animate-pulse" />
                      인식 대기 중
                    </div>
                  )}
                  {status === "preparing" && (
                    <div className="flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/20 px-2 py-1 rounded">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      준비 중...
                    </div>
                  )}
                  {status === "uploading" && (
                    <div className="flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/20 px-2 py-1 rounded">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      파일 업로드 중...
                    </div>
                  )}
                  {status === "saved" && (
                    <div className="flex items-center gap-1.5 text-xs font-medium text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/20 px-2 py-1 rounded">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      파일 저장 성공
                    </div>
                  )}
                  {status === "upload_failed" && (
                    <div className="flex items-center gap-1.5 text-xs font-medium text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/20 px-2 py-1 rounded">
                      <AlertCircle className="w-3.5 h-3.5" />
                      업로드 실패
                    </div>
                  )}
                  {status === "recognizing" && (
                    <div className="flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/20 px-2 py-1 rounded">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      텍스트 분석(OCR) 중...
                    </div>
                  )}
                  {(status === "success" || status === "recognition_success") && (
                    <div className="flex items-center gap-1.5 text-xs font-medium text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/20 px-2 py-1 rounded">
                      <CheckCircle2 className="w-3.5 h-3.5 animate-none" />
                      인식 완료
                    </div>
                  )}
                  {(status === "partial" || status === "recognition_partial") && (
                    <div className="flex items-center gap-1.5 text-xs font-medium text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/20 px-2 py-1 rounded">
                      <CheckCircle2 className="w-3.5 h-3.5 animate-none" />
                      인식 완료 (검토 필요)
                    </div>
                  )}
                  {(status === "failed" || status === "recognition_failed") && (
                    <div className="flex items-center gap-1.5 text-xs font-medium text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/20 px-2 py-1 rounded">
                      <AlertCircle className="w-3.5 h-3.5 animate-none" />
                      텍스트 인식 실패
                    </div>
                  )}
                  {(status === "skipped" || status === "recognition_skipped") && (
                    <div className="flex items-center gap-1.5 text-xs font-medium text-neutral-600 dark:text-neutral-400 bg-neutral-50 dark:bg-neutral-800/20 px-2 py-1 rounded">
                      <CheckCircle2 className="w-3.5 h-3.5 animate-none" />
                      인식 안 함
                    </div>
                  )}
                </>
              )}

              {(prepOcrState !== 'preparing' && prepOcrState !== 'recognizing' && status !== 'uploading' && status !== 'recognizing' && status !== 'preparing' && !(side === "front" ? frontPdfLoading : backPdfLoading)) && (
                <div className="flex flex-col gap-1.5 mt-2 w-full">
                  <button
                    type="button"
                    onClick={() => {
                      const origBlob = side === "front" ? frontOriginalBlob : backOriginalBlob;
                      const origBaseName = side === "front" ? frontOriginalBaseName : backOriginalBaseName;
                      if (origBlob) {
                        const url = URL.createObjectURL(origBlob);
                        setManualCorrectionState({
                          side,
                          originalBlob: origBlob,
                          originalUrl: url,
                          baseName: origBaseName
                        });
                        setManualCorners([
                          { x: 0.15, y: 0.15 },
                          { x: 0.85, y: 0.15 },
                          { x: 0.85, y: 0.85 },
                          { x: 0.15, y: 0.85 }
                        ]);
                      }
                    }}
                    className="w-full py-1.5 px-3 text-xs font-bold text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/20 hover:bg-blue-100 dark:hover:bg-blue-950/30 rounded-lg transition"
                  >
                    수동 원근 보정
                  </button>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={triggerSelect}
                      className="flex-1 py-1 px-3 text-xs font-semibold text-neutral-700 dark:text-neutral-300 bg-white dark:bg-neutral-800 border border-neutral-300 dark:border-neutral-700 rounded-lg hover:bg-neutral-50 dark:hover:bg-neutral-700/50"
                    >
                      변경
                    </button>
                    <button
                      type="button"
                      onClick={handleClear}
                      className="flex-1 py-1 px-3 text-xs font-semibold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/10 hover:bg-rose-100 dark:hover:bg-rose-950/20 rounded-lg"
                    >
                      삭제
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div
            onClick={triggerSelect}
            onDragOver={handleDragOver}
            onDrop={handleDrop}
            className="flex-1 min-h-[140px] border-2 border-dashed border-neutral-200 dark:border-neutral-700 hover:border-emerald-500 hover:bg-emerald-50/30 dark:hover:bg-emerald-950/10 rounded-xl p-6 flex flex-col items-center justify-center cursor-pointer transition-colors"
          >
            <Upload className="w-6 h-6 text-neutral-400 mb-2" />
            <p className="text-xs font-bold text-neutral-700 dark:text-neutral-300">
              {sideLabel} 파일 선택 (사진, PDF)
            </p>
            <p className="text-[11px] text-neutral-400 dark:text-neutral-500 mt-1 text-center leading-tight">
              PNG, JPG, WEBP 및 PDF 업로드 가능<br />
              <span className="text-emerald-600 dark:text-emerald-400 font-medium">※ 한 파일에 앞/뒷면 동시 존재 시 자동 구분 인식</span>
            </p>
          </div>
        )}
      </div>
    );
  };

  if (!isOpen) return null;

  return createPortal(
    <div 
      className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onMouseUp={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          requestClose("backdrop");
        }
      }}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.95 }}
        onClick={(e) => e.stopPropagation()}
        className="bg-white dark:bg-neutral-900 rounded-3xl shadow-2xl w-full max-w-2xl overflow-hidden flex flex-col max-h-[90vh] relative"
      >
        {/* Local OCR Loader Overlay */}
        {isLocalOcrRunning && (
          <div className="absolute inset-0 bg-white/85 dark:bg-neutral-900/85 z-50 flex flex-col items-center justify-center p-6 space-y-4">
            <Loader2 className="w-10 h-10 text-blue-600 animate-spin" />
            <div className="text-center space-y-1">
              <p className="text-sm font-semibold text-neutral-800 dark:text-neutral-200">{ocrStepText}</p>
              <p className="text-xs text-neutral-400">{ocrProgressVal}% 완료</p>
            </div>
            <div className="w-48 h-1.5 bg-neutral-100 rounded-full overflow-hidden">
              <div className="h-full bg-blue-600 transition-all duration-300" style={{ width: `${ocrProgressVal}%` }} />
            </div>
          </div>
        )}

        {/* Header */}
        <div className="p-5 border-b border-neutral-100 dark:border-neutral-800 flex justify-between items-center bg-neutral-50 dark:bg-neutral-900/50">
          <div className="flex items-center gap-3">
            <h2 className="text-lg font-bold text-neutral-900 dark:text-neutral-100">
              외국인등록증 {step === "review" && "· 정보 검토"}
            </h2>
            {/* 실시간 잔여 OCR 횟수 표기 배지 */}
            <div className="flex items-center gap-1.5 px-3 py-1 bg-emerald-500/10 dark:bg-emerald-950/40 border border-emerald-500/20 dark:border-emerald-800/60 rounded-xl text-xs font-bold text-emerald-700 dark:text-emerald-300 shadow-xs">
              <Sparkles size={14} className="text-emerald-500 fill-emerald-500" />
              <span>OCR: <strong className="text-emerald-600 dark:text-emerald-400 font-black">{remainingOcrCount.toLocaleString()}회</strong></span>
            </div>
          </div>
          <button 
            type="button"
            onClick={() => requestClose("close_button")} 
            className="p-1.5 hover:bg-neutral-200 dark:hover:bg-neutral-700 rounded-lg text-neutral-500 dark:text-neutral-400 transition-colors"
            aria-label="등록증 OCR 창 닫기"
          >
            <X size={20} />
          </button>
        </div>
        
        {/* Body */}
        <div className="p-6 overflow-y-auto flex-1">
          {step === "selection" ? (
            <div className="space-y-6">
              {/* Card Type Selector */}
              <div className="space-y-4">
                <div className="flex gap-2 p-1 bg-neutral-100 dark:bg-neutral-800 rounded-xl">
                  {[
                    { id: "alien_registration_card_blue", label: "등록증" },
                    { id: "overseas_korean_resident_card_yellow", label: "거소증" },
                    { id: "permanent_resident_card_green", label: "영주증" }
                  ].map(type => (
                    <button
                      key={type.id}
                      type="button"
                      onClick={() => handleCardTypeChange(type.id as any)}
                      className={`flex-1 py-2 text-sm font-bold rounded-lg transition-colors ${
                        cardType === type.id 
                          ? "bg-white dark:bg-neutral-700 shadow text-neutral-900 dark:text-neutral-100" 
                          : "text-neutral-500 hover:text-neutral-700 dark:hover:text-neutral-300"
                      }`}
                    >
                      {type.label}
                    </button>
                  ))}
                </div>

                {/* Card Layout Version Selector */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between p-3.5 bg-neutral-50 dark:bg-neutral-800/40 rounded-2xl border border-neutral-200/50 dark:border-neutral-800/80 gap-3">
                  <div className="flex flex-col">
                    <span className="text-xs font-bold text-neutral-800 dark:text-neutral-200">등록증 디자인 레이아웃</span>
                    <span className="text-[10px] text-neutral-400 dark:text-neutral-500 mt-0.5">2023.04.01 이후 디자인 변경 적용</span>
                  </div>
                  <div className="flex gap-1.5 p-1 bg-neutral-100 dark:bg-neutral-800 rounded-xl shrink-0 self-start sm:self-auto">
                    {[
                      { id: "modern", label: "신형 (2023-04-01 이후)" },
                      { id: "legacy", label: "구형 (2023-03-31 이전)" }
                    ].map(ver => (
                      <button
                        key={ver.id}
                        type="button"
                        onClick={() => handleLayoutVersionChange(ver.id as any)}
                        className={`px-3 py-1.5 text-xs font-bold rounded-lg transition-all ${
                          layoutVersion === ver.id 
                            ? "bg-white dark:bg-neutral-700 shadow text-neutral-900 dark:text-neutral-100" 
                            : "text-neutral-500 hover:text-neutral-700 dark:hover:text-neutral-300"
                        }`}
                      >
                        {ver.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Single File Upload Area */}
              <div className="w-full">
                <input
                  type="file"
                  ref={frontInputRef}
                  onChange={(e) => {
                    const selected = e.target.files?.[0];
                    if (selected) handleSingleFileChange(selected);
                  }}
                  accept="image/*,application/pdf"
                  className="hidden"
                />

                {frontFile ? (
                  <div className="border border-neutral-200 dark:border-neutral-700 rounded-2xl p-5 bg-neutral-50/50 dark:bg-neutral-800/30 flex flex-col gap-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="p-3 bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400 rounded-xl shrink-0">
                          <FileText className="w-6 h-6" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-neutral-800 dark:text-neutral-200 truncate" title={frontFile.name}>
                            {frontFile.name}
                          </p>
                          <p className="text-xs text-neutral-400 mt-0.5">
                            {(frontFile.size / 1024).toFixed(1)} KB
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => frontInputRef.current?.click()}
                          className="px-3 py-1.5 text-xs font-semibold text-neutral-700 dark:text-neutral-300 bg-white dark:bg-neutral-800 border border-neutral-300 dark:border-neutral-700 rounded-lg hover:bg-neutral-50 dark:hover:bg-neutral-700"
                        >
                          변경
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setFrontFile(null);
                            setFrontPreview("");
                          }}
                          className="px-3 py-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/20 rounded-lg hover:bg-rose-100 dark:hover:bg-rose-950/40"
                        >
                          삭제
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center justify-between p-3.5 bg-blue-50/80 dark:bg-blue-950/30 border border-blue-200/60 dark:border-blue-900/40 rounded-xl text-xs text-blue-800 dark:text-blue-300">
                      <span className="flex items-center gap-1.5 font-bold">
                        <Sparkles className="w-4 h-4 text-amber-500 fill-amber-500 animate-pulse" />
                        업로드 완료 · AI 자동 분석이 진행됩니다
                      </span>
                      <button
                        type="button"
                        onClick={() => runFastGeminiOcrPipeline(frontFile)}
                        disabled={isLocalOcrRunning}
                        className="px-3 py-1.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition shadow-xs cursor-pointer disabled:opacity-50"
                      >
                        {isLocalOcrRunning ? "AI 분석 중..." : "⚡ AI 분석 시작"}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div
                    onClick={() => frontInputRef.current?.click()}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      const dropped = e.dataTransfer.files?.[0];
                      if (dropped) handleSingleFileChange(dropped);
                    }}
                    className="border-2 border-dashed border-neutral-200 dark:border-neutral-700 hover:border-blue-500 hover:bg-blue-50/20 dark:hover:bg-blue-950/10 rounded-2xl p-10 flex flex-col items-center justify-center cursor-pointer transition-all text-center group"
                  >
                    <div className="p-4 bg-neutral-100 dark:bg-neutral-800 group-hover:bg-blue-100 dark:group-hover:bg-blue-950/50 rounded-2xl mb-3 transition-colors">
                      <Upload className="w-8 h-8 text-neutral-400 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors" />
                    </div>
                    <p className="text-sm font-bold text-neutral-800 dark:text-neutral-200">
                      등록증 파일 선택 또는 드래그 앤 드롭
                    </p>
                    <p className="text-xs text-neutral-400 dark:text-neutral-500 mt-2 max-w-sm leading-relaxed">
                      PNG, JPG, WEBP 및 PDF 파일 지원<br />
                      <span className="text-blue-600 dark:text-blue-400 font-semibold">※ 업로드 시 초고속 AI가 신분증 정보를 자동으로 즉시 인식합니다.</span>
                    </p>
                  </div>
                )}
              </div>
            </div>
          ) : (
            // Review Step Layout
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Previews Left */}
              <div className="lg:col-span-5 space-y-4">
                <h3 className="text-xs font-bold text-neutral-500 dark:text-neutral-400 uppercase tracking-wider">
                  등록증 이미지 미리보기
                </h3>
                
                {frontFile && (
                  <div className="border border-neutral-200 dark:border-neutral-800 rounded-xl p-3 bg-neutral-50/50 dark:bg-neutral-800/30">
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-[10px] uppercase font-bold text-neutral-400">등록증 이미지</span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setFrontRotation((prev) => (prev + 270) % 360)}
                          className="px-2 py-0.5 text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-700 rounded-lg transition-colors flex items-center gap-1"
                          title="반시계방향 90° 회전"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>↺ 90°</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setFrontRotation((prev) => (prev + 90) % 360)}
                          className="px-2 py-0.5 text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-700 rounded-lg transition-colors flex items-center gap-1"
                          title="시계방향 90° 회전"
                        >
                          <RotateCw className="w-3 h-3" />
                          <span>↻ 90°</span>
                        </button>
                      </div>
                    </div>
                    <div className="mt-1 min-h-[220px] max-h-[360px] bg-neutral-100 dark:bg-neutral-800 rounded-lg overflow-hidden flex flex-col items-center justify-center border border-neutral-200/50 relative p-2">
                      {frontPdfLoading ? (
                        <div className="flex flex-col items-center justify-center text-center space-y-2 p-4">
                          <Loader2 className="w-6 h-6 text-blue-600 animate-spin" />
                          <span className="text-xs text-neutral-500 dark:text-neutral-400">PDF 페이지를 준비하고 있습니다.</span>
                        </div>
                      ) : frontPdfError ? (
                        <div className="flex flex-col items-center justify-center text-center space-y-2 p-4 text-rose-600 dark:text-rose-400">
                          <AlertCircle className="w-6 h-6 shrink-0" />
                          <span className="text-xs font-semibold">{frontPdfError}</span>
                        </div>
                      ) : frontPreview ? (
                        <img 
                          referrerPolicy="no-referrer" 
                          src={frontPreview} 
                          alt="Front Card" 
                          style={{ transform: `rotate(${frontRotation}deg)` }}
                          className="max-w-full max-h-[340px] object-contain animate-none cursor-pointer hover:opacity-90 transition-transform duration-200"
                          onClick={() => setZoomedImage({ url: frontPreview, side: "front", rotation: frontRotation })}
                        />
                      ) : (
                        <FileText className="w-8 h-8 text-neutral-400" />
                      )}
                    </div>
                    <div className="mt-2 flex flex-col gap-1 text-xs">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="text-neutral-500 truncate max-w-[150px]" title={frontFile.name}>
                          {frontFile.name}
                        </span>
                        {(frontFile.type === "application/pdf" || frontFile.name.toLowerCase().endsWith(".pdf")) && (
                          <span className="px-1 py-0.5 text-[9px] font-bold text-rose-600 bg-rose-100 dark:text-rose-400 dark:bg-rose-950/40 rounded shrink-0">
                            PDF ({frontPdfPage} / {frontPdfPageCount} 페이지)
                          </span>
                        )}
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-neutral-500">인식 결과</span>
                        <span className="font-semibold text-blue-600 dark:text-blue-400">{getFrontStatusLabel()}</span>
                      </div>
                      {frontCropStatus === "loading" && (
                        <div className="flex items-center justify-between mt-1 text-[10px]">
                          <span className="text-neutral-500">크롭 상태</span>
                          <span className="text-neutral-500 animate-pulse">영역 분석 중...</span>
                        </div>
                      )}
                      {frontCropStatus === "success" && (
                        <div className="flex items-center justify-between mt-1 text-[10px]">
                          <span className="text-neutral-500">크롭 상태</span>
                          <span className="text-emerald-600">원근 보정 완료</span>
                        </div>
                      )}
                      {frontCropStatus === "fallback" && (
                        <div className="flex items-center justify-between mt-1 text-[10px]">
                          <span className="text-neutral-500">크롭 상태</span>
                          <span className="text-amber-600">자동 크롭 완료</span>
                        </div>
                      )}
                      {frontCropStatus === "failed" && (
                        <div className="flex items-center justify-between mt-1 text-[10px]">
                          <span className="text-neutral-500">크롭 상태</span>
                          <span className="text-rose-600">등록증 영역 인식 실패</span>
                        </div>
                      )}
                      {frontOriginalBlob && (
                        <button
                          type="button"
                          onClick={() => {
                            const url = URL.createObjectURL(frontOriginalBlob);
                            setManualCorrectionState({
                              side: "front",
                              originalBlob: frontOriginalBlob,
                              originalUrl: url,
                              baseName: frontOriginalBaseName
                            });
                            setManualCorners([
                              { x: 0.15, y: 0.15 },
                              { x: 0.85, y: 0.15 },
                              { x: 0.85, y: 0.85 },
                              { x: 0.15, y: 0.85 }
                            ]);
                          }}
                          className="mt-2.5 w-full py-1.5 px-3 text-xs font-bold text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/20 hover:bg-blue-100 dark:hover:bg-blue-950/30 rounded-lg transition"
                        >
                          수동 원근 보정
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {backFile && (
                  <div className="border border-neutral-200 dark:border-neutral-800 rounded-xl p-3 bg-neutral-50/50 dark:bg-neutral-800/30">
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="text-[10px] uppercase font-bold text-neutral-400">뒷면</span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setBackRotation((prev) => (prev + 270) % 360)}
                          className="px-2 py-0.5 text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-700 rounded-lg transition-colors flex items-center gap-1"
                          title="반시계방향 90° 회전"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>↺ 90°</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setBackRotation((prev) => (prev + 90) % 360)}
                          className="px-2 py-0.5 text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-700 rounded-lg transition-colors flex items-center gap-1"
                          title="시계방향 90° 회전"
                        >
                          <RotateCw className="w-3 h-3" />
                          <span>↻ 90°</span>
                        </button>
                      </div>
                    </div>
                    <div className="mt-1 min-h-[220px] max-h-[360px] bg-neutral-100 dark:bg-neutral-800 rounded-lg overflow-hidden flex flex-col items-center justify-center border border-neutral-200/50 relative p-2">
                      {backPdfLoading ? (
                        <div className="flex flex-col items-center justify-center text-center space-y-2 p-4">
                          <Loader2 className="w-6 h-6 text-blue-600 animate-spin" />
                          <span className="text-xs text-neutral-500 dark:text-neutral-400">PDF 페이지를 준비하고 있습니다.</span>
                        </div>
                      ) : backPdfError ? (
                        <div className="flex flex-col items-center justify-center text-center space-y-2 p-4 text-rose-600 dark:text-rose-400">
                          <AlertCircle className="w-6 h-6 shrink-0" />
                          <span className="text-xs font-semibold">{backPdfError}</span>
                        </div>
                      ) : backPreview ? (
                        <img 
                          referrerPolicy="no-referrer" 
                          src={backPreview} 
                          alt="Back Card" 
                          style={{ transform: `rotate(${backRotation}deg)` }}
                          className="max-w-full max-h-[340px] object-contain animate-none cursor-pointer hover:opacity-90 transition-transform duration-200"
                          onClick={() => setZoomedImage({ url: backPreview, side: "back", rotation: backRotation })}
                        />
                      ) : (
                        <FileText className="w-8 h-8 text-neutral-400" />
                      )}
                    </div>
                    <div className="mt-2 flex flex-col gap-1 text-xs">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="text-neutral-500 truncate max-w-[150px]" title={backFile.name}>
                          {backFile.name}
                        </span>
                        {(backFile.type === "application/pdf" || backFile.name.toLowerCase().endsWith(".pdf")) && (
                          <span className="px-1 py-0.5 text-[9px] font-bold text-rose-600 bg-rose-100 dark:text-rose-400 dark:bg-rose-950/40 rounded shrink-0">
                            PDF ({backPdfPage} / {backPdfPageCount} 페이지)
                          </span>
                        )}
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-neutral-500">인식 결과</span>
                        <span className="font-semibold text-neutral-500">{getBackStatusLabel()}</span>
                      </div>
                      {backCropStatus === "loading" && (
                        <div className="flex items-center justify-between mt-1 text-[10px]">
                          <span className="text-neutral-500">크롭 상태</span>
                          <span className="text-neutral-500 animate-pulse">영역 분석 중...</span>
                        </div>
                      )}
                      {backCropStatus === "success" && (
                        <div className="flex items-center justify-between mt-1 text-[10px]">
                          <span className="text-neutral-500">크롭 상태</span>
                          <span className="text-emerald-600">원근 보정 완료</span>
                        </div>
                      )}
                      {backCropStatus === "fallback" && (
                        <div className="flex items-center justify-between mt-1 text-[10px]">
                          <span className="text-neutral-500">크롭 상태</span>
                          <span className="text-amber-600">자동 크롭 완료</span>
                        </div>
                      )}
                      {backCropStatus === "failed" && (
                        <div className="flex items-center justify-between mt-1 text-[10px]">
                          <span className="text-neutral-500">크롭 상태</span>
                          <span className="text-rose-600">등록증 영역 인식 실패</span>
                        </div>
                      )}
                      {backOriginalBlob && (
                        <button
                          type="button"
                          onClick={() => {
                            const url = URL.createObjectURL(backOriginalBlob);
                            setManualCorrectionState({
                              side: "back",
                              originalBlob: backOriginalBlob,
                              originalUrl: url,
                              baseName: backOriginalBaseName
                            });
                            setManualCorners([
                              { x: 0.15, y: 0.15 },
                              { x: 0.85, y: 0.15 },
                              { x: 0.85, y: 0.85 },
                              { x: 0.15, y: 0.85 }
                            ]);
                          }}
                          className="mt-2.5 w-full py-1.5 px-3 text-xs font-bold text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/20 hover:bg-blue-100 dark:hover:bg-blue-950/30 rounded-lg transition"
                        >
                          수동 원근 보정
                        </button>
                      )}
                    </div>
                    <p className="text-[10px] text-neutral-400 dark:text-neutral-500 mt-2 leading-relaxed">
                      뒷면 파일이 선택되었습니다. 뒷면 상세 인식 기능은 아직 제공되지 않습니다.
                    </p>
                  </div>
                )}
              </div>

              {/* Editable Fields Right */}
              <div className="lg:col-span-7 space-y-4">
                <h3 className="text-xs font-bold text-neutral-500 dark:text-neutral-400 uppercase tracking-wider">
                  인식 정보 입력 및 검토
                </h3>
                
                <div className="space-y-3 p-4 bg-neutral-50 dark:bg-neutral-800/30 border border-neutral-200/60 dark:border-neutral-800 rounded-2xl">
                  {[
                    { key: "customerName" as const, label: "성명(영문)" },
                    { key: "customerNameKor" as const, label: "성명(한글)" },
                    { key: "customerBirthDate" as const, label: "생년월일" },
                    { key: "nationality" as const, label: "국적" },
                    { key: "registrationNumber" as const, label: "외국인등록번호" },
                    { key: "gender" as const, label: "성별" },
                    { key: "visaType" as const, label: "체류자격" },
                    { key: "issueDate" as const, label: "발급일자" },
                    { key: "stayStartDate" as const, label: "체류시작일" },
                    { key: "stayEndDate" as const, label: "체류만료일" },
                    { key: "customerAddress" as const, label: "체류지 주소" }
                  ].map(field => {
                    const value = reviewedFields[field.key] || "";
                    const warning = getFieldWarning(field.key, value);
                    return (
                      <div key={field.key} className="space-y-1">
                        <label className="text-[11px] font-bold text-neutral-500 dark:text-neutral-400">
                          {field.label}
                        </label>
                        <input
                          type="text"
                          value={value}
                          onChange={(e) => handleFieldChange(field.key, e.target.value)}
                          className={`w-full px-3 py-1.5 text-sm bg-white dark:bg-neutral-900 border ${
                            warning 
                              ? "border-amber-400 focus:border-amber-500 focus:ring-1 focus:ring-amber-400" 
                              : "border-neutral-300 dark:border-neutral-700 focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                          } rounded-lg outline-none transition`}
                        />
                        {warning && (
                          <div className="text-[10px] text-amber-600 dark:text-amber-400 flex items-center gap-1.5 mt-0.5">
                            <AlertCircle className="w-3 h-3 shrink-0" />
                            <span>{warning}</span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
                <div className="space-y-3 p-4 bg-neutral-50 dark:bg-neutral-800/30 border border-neutral-200/60 dark:border-neutral-800 rounded-2xl">
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-neutral-500 dark:text-neutral-400">
                      체류기간 (줄바꿈으로 구분)
                    </label>
                    <textarea
                      value={reviewedFields.stayPeriodTable?.join("\n") || ""}
                      onChange={(e) => {
                        setReviewedFields(prev => ({ ...prev, stayPeriodTable: e.target.value.split("\n") }));
                        setUserEditedKeys(prev => ({ ...prev, stayPeriodTable: true }));
                      }}
                      rows={3}
                      className="w-full px-3 py-1.5 text-sm bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 rounded-lg outline-none transition resize-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-bold text-neutral-500 dark:text-neutral-400">
                      체류지 (줄바꿈으로 구분)
                    </label>
                    <textarea
                      value={reviewedFields.addressHistoryTable?.join("\n") || ""}
                      onChange={(e) => {
                        setReviewedFields(prev => ({ ...prev, addressHistoryTable: e.target.value.split("\n") }));
                        setUserEditedKeys(prev => ({ ...prev, addressHistoryTable: true }));
                      }}
                      rows={3}
                      className="w-full px-3 py-1.5 text-sm bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 focus:border-blue-500 focus:ring-1 focus:ring-blue-500 rounded-lg outline-none transition resize-none"
                    />
                  </div>
                </div>
              </div>

              {/* Full-width Collapsible Diagnostic Dashboard */}
              {Object.keys(ocrDiagnostics).length > 0 && (
                <div className="lg:col-span-12 mt-4 border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden bg-neutral-50 dark:bg-neutral-800/30">
                  <button
                    type="button"
                    onClick={() => setIsDiagnosticsExpanded(!isDiagnosticsExpanded)}
                    className="w-full flex items-center justify-between px-5 py-4 bg-neutral-100/70 dark:bg-neutral-800/80 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors text-left"
                  >
                    <div className="flex items-center gap-2">
                      <Sparkles className="w-4.5 h-4.5 text-blue-600 dark:text-blue-400" />
                      <span className="text-sm font-bold text-neutral-800 dark:text-neutral-200">
                        OCR 필드별 상세 진단 정보 (Diagnostics)
                      </span>
                    </div>
                    <span className="text-xs text-neutral-500 font-semibold flex items-center gap-1.5">
                      {isDiagnosticsExpanded ? "접기" : "진단 정보 펼쳐보기"}
                      <ChevronDown className={`w-4 h-4 transition-transform duration-200 ${isDiagnosticsExpanded ? "rotate-180" : ""}`} />
                    </span>
                  </button>
                  
                  {isDiagnosticsExpanded && (
                    <div className="p-5 border-t border-neutral-200/50 dark:border-neutral-800 max-h-[350px] overflow-y-auto space-y-4">
                      {/* Selected Layout Version Info */}
                      <div className="flex items-center gap-2 px-3 py-2 bg-blue-50 dark:bg-blue-950/20 border border-blue-200 dark:border-blue-900/50 rounded-xl text-xs font-semibold text-blue-700 dark:text-blue-300">
                        <span>적용된 카드 레이아웃:</span>
                        <span className="px-2 py-0.5 rounded bg-blue-600 text-white font-bold">
                          {layoutVersion === "legacy" ? "구형 (2023-03-31 이전)" : "신형 (2023-04-01 이후)"}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {[
                          { key: "fullName", label: "성명 (fullName)" },
                          { key: "alienRegistrationNumber", label: "외국인등록번호 (alienRegistrationNumber)" },
                          { key: "gender", label: "성별 (gender)" },
                          { key: "nationality", label: "국적 (nationality)" },
                          { key: "statusOfStay", label: "체류자격 (statusOfStay)" },
                          { key: "issueDate", label: "발급일자 (issueDate)" }
                        ].map((field) => {
                          const diag = ocrDiagnostics[field.key];
                          if (!diag) return null;

                          if (field.key === "statusOfStay") {
                            return (
                              <div key={field.key} className="md:col-span-2 p-4 bg-white dark:bg-neutral-900 border border-neutral-200/60 dark:border-neutral-800/80 rounded-xl space-y-3">
                                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between border-b border-neutral-100 dark:border-neutral-800 pb-2 gap-2">
                                  <span className="text-xs font-bold text-blue-600 dark:text-blue-400 flex items-center gap-1.5">
                                    <Sparkles className="w-3.5 h-3.5" />
                                    {field.label}
                                  </span>
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-blue-50 dark:bg-blue-950/30 text-blue-600 dark:text-blue-400">
                                      Canonical Key: {diag.canonicalFieldKey || "statusOfStay"}
                                    </span>
                                    <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400">
                                      Source Dimensions: {diag.sourceCropDimensions || "N/A"}
                                    </span>
                                    <span className={`px-1.5 py-0.5 text-[10px] font-bold rounded ${diag.specializedBranchExecuted === "YES" ? "bg-emerald-50 text-emerald-600" : "bg-rose-50 text-rose-600"}`}>
                                      Specialized Branch Executed: {diag.specializedBranchExecuted || "NO"}
                                    </span>
                                  </div>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                  {diag.candidates?.map((candidate: any, cIdx: number) => {
                                    const isSelected = diag.selectedCandidate === candidate.name;
                                    return (
                                      <div key={candidate.name ? `cand-${cIdx}-${candidate.name}` : `cand-${cIdx}`} className={`p-2.5 rounded-lg border text-xs space-y-2 transition-all ${
                                        isSelected 
                                          ? "border-emerald-500 bg-emerald-50/25 dark:bg-emerald-950/10" 
                                          : "border-neutral-200 dark:border-neutral-800 bg-neutral-50/50 dark:bg-neutral-800/20"
                                      }`}>
                                        <div className="flex items-center justify-between">
                                          <span className="font-bold text-[11px] truncate" title={candidate.label}>{candidate.label}</span>
                                          {isSelected && (
                                            <span className="px-1 py-0.2 text-[8px] font-bold rounded bg-emerald-500 text-white shrink-0">
                                              선택됨
                                            </span>
                                          )}
                                        </div>

                                        {/* Render preprocessed candidate preview image */}
                                        {candidate.previewUrl && (
                                          <div className="aspect-[4/1] w-full bg-neutral-100 dark:bg-neutral-950 rounded border border-neutral-200/50 dark:border-neutral-800 overflow-hidden flex items-center justify-center p-1">
                                            <img 
                                              referrerPolicy="no-referrer"
                                              src={candidate.previewUrl} 
                                              alt={candidate.label} 
                                              className="max-w-full max-h-full object-contain filter dark:invert" 
                                            />
                                          </div>
                                        )}

                                        <div className="space-y-1">
                                          <div>
                                            <span className="text-[9px] text-neutral-400 font-semibold block">인식 결과 (Raw)</span>
                                            <code className="block px-1 py-0.5 bg-neutral-100 dark:bg-neutral-950 rounded text-[10px] truncate">
                                              {candidate.rawText || "(Empty)"}
                                            </code>
                                          </div>
                                          <div>
                                            <span className="text-[9px] text-neutral-400 font-semibold block">파싱값</span>
                                            <code className="block px-1 py-0.5 bg-neutral-100 dark:bg-neutral-950 rounded text-[10px] font-bold text-blue-600 dark:text-blue-400">
                                              {candidate.parsedValue || "(None)"}
                                            </code>
                                          </div>
                                          <div className="flex justify-between items-center text-[9px] text-neutral-400">
                                            <span>신뢰도</span>
                                            <span className="font-bold">{Math.round(candidate.confidence)}%</span>
                                          </div>
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>

                                <div className="bg-neutral-100/55 dark:bg-neutral-950/40 p-2.5 rounded-lg text-xs space-y-1.5 border border-neutral-200/50 dark:border-neutral-800/50">
                                  <div className="flex items-center justify-between">
                                    <span className="text-neutral-500">최종 파싱된 비자 코드:</span>
                                    <span className="font-bold text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/40 px-1.5 py-0.5 rounded">
                                      {diag.parsedValue || "(없음)"}
                                    </span>
                                  </div>
                                  <div className="flex items-center justify-between">
                                    <span className="text-neutral-500">선택된 후보:</span>
                                    <span className="font-semibold text-neutral-700 dark:text-neutral-300">
                                      {diag.selectedCandidateLabel || "None"}
                                    </span>
                                  </div>
                                  {diag.failureReason && (
                                    <div className="text-[10px] text-rose-600 dark:text-rose-400 font-medium flex items-center gap-1.5 border-t border-neutral-200/40 dark:border-neutral-800/40 pt-1.5 mt-1">
                                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                                      <span>오류/경고: {diag.failureReason}</span>
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          }

                          if (field.key === "nationality") {
                            return (
                              <div key={field.key} className="md:col-span-2 p-4 bg-white dark:bg-neutral-900 border border-neutral-200/60 dark:border-neutral-800/80 rounded-xl space-y-3">
                                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between border-b border-neutral-100 dark:border-neutral-800 pb-2 gap-2">
                                  <span className="text-xs font-bold text-blue-600 dark:text-blue-400 flex items-center gap-1.5">
                                    <Sparkles className="w-3.5 h-3.5" />
                                    {field.label}
                                  </span>
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-blue-50 dark:bg-blue-950/30 text-blue-600 dark:text-blue-400">
                                      Canonical Key: nationality
                                    </span>
                                    <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400">
                                      Source Dimensions: {diag.cropDimensions ? `${diag.cropDimensions.width}x${diag.cropDimensions.height}` : "N/A"}
                                    </span>
                                  </div>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                                  {diag.candidates?.map((candidate: any, cIdx: number) => {
                                    const isSelected = diag.selectedCandidate === candidate.name;
                                    const bestMatchNat = candidate.bestMatchNat || "None";
                                    const bestMatchScore = candidate.bestMatchScore || 0;
                                    return (
                                      <div key={candidate.name ? `cand-2-${candidate.name}-${cIdx}` : `cand-2-${cIdx}`} className={`p-2.5 rounded-lg border text-xs space-y-2 transition-all ${
                                        isSelected 
                                          ? "border-emerald-500 bg-emerald-50/25 dark:bg-emerald-950/10" 
                                          : "border-neutral-200 dark:border-neutral-800 bg-neutral-50/50 dark:bg-neutral-800/20"
                                      }`}>
                                        <div className="flex items-center justify-between">
                                          <span className="font-bold text-[11px] truncate" title={candidate.label}>{candidate.label}</span>
                                          {isSelected && (
                                            <span className="px-1 py-0.2 text-[8px] font-bold rounded bg-emerald-500 text-white shrink-0">
                                              선택됨
                                            </span>
                                          )}
                                        </div>

                                        {/* Render preprocessed candidate preview image */}
                                        {candidate.previewUrl && (
                                          <div className="aspect-[4/1] w-full bg-neutral-100 dark:bg-neutral-950 rounded border border-neutral-200/50 dark:border-neutral-800 overflow-hidden flex items-center justify-center p-1">
                                            <img 
                                              referrerPolicy="no-referrer"
                                              src={candidate.previewUrl} 
                                              alt={candidate.label} 
                                              className="max-w-full max-h-full object-contain filter dark:invert" 
                                            />
                                          </div>
                                        )}

                                        <div className="space-y-1">
                                          <div>
                                            <span className="text-[9px] text-neutral-400 font-semibold block">인식 결과 (Raw)</span>
                                            <code className="block px-1 py-0.5 bg-neutral-100 dark:bg-neutral-950 rounded text-[10px] truncate font-mono">
                                              {candidate.rawText || "(Empty)"}
                                            </code>
                                          </div>
                                          <div>
                                            <span className="text-[9px] text-neutral-400 font-semibold block">정규화된 영문명</span>
                                            <code className="block px-1 py-0.5 bg-neutral-100 dark:bg-neutral-950 rounded text-[10px] font-bold text-blue-600 dark:text-blue-400 truncate font-mono">
                                              {candidate.parsedValue || "(None)"}
                                            </code>
                                          </div>
                                          <div>
                                            <span className="text-[9px] text-neutral-400 font-semibold block">최적 관리자 매칭</span>
                                            <div className="flex justify-between items-center text-[10px] mt-0.5">
                                              <span className="font-semibold text-neutral-700 dark:text-neutral-300 truncate max-w-[80px]" title={bestMatchNat}>
                                                {bestMatchNat}
                                              </span>
                                              <span className={`font-mono font-bold shrink-0 ${bestMatchScore >= 0.72 ? "text-emerald-600" : "text-rose-500"}`}>
                                                {bestMatchScore === 1.0 ? "Exact (1.0)" : bestMatchScore.toFixed(4)}
                                              </span>
                                            </div>
                                          </div>
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>

                                <div className="bg-neutral-100/55 dark:bg-neutral-950/40 p-3 rounded-lg text-xs space-y-2.5 border border-neutral-200/50 dark:border-neutral-800/50">
                                  <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-2 border-b border-neutral-200/40 dark:border-neutral-800/40 pb-2.5">
                                    <div className="space-y-1.5">
                                      <div className="flex items-center justify-between">
                                        <span className="text-neutral-500">선택된 OCR 후보:</span>
                                        <span className="font-semibold text-neutral-700 dark:text-neutral-300">
                                          {diag.selectedCandidateLabel || "None"}
                                        </span>
                                      </div>
                                      <div className="flex items-center justify-between">
                                        <span className="text-neutral-500">매칭 방식 (Match Method):</span>
                                        <span className={`font-bold px-1.5 py-0.5 rounded text-[10px] ${
                                          diag.matchMethod === "Exact"
                                            ? "bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400"
                                            : diag.matchMethod === "Fuzzy"
                                              ? "bg-amber-100 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400"
                                              : diag.matchMethod === "ordered-character"
                                                ? "bg-blue-100 dark:bg-blue-950/40 text-blue-700 dark:text-blue-400 font-medium"
                                                : "bg-neutral-100 dark:bg-neutral-800 text-neutral-600"
                                        }`}>
                                          {diag.matchMethod || "None"}
                                        </span>
                                      </div>
                                      <div className="flex items-center justify-between">
                                        <span className="text-neutral-500">최고 유사도 점수 (Best Score):</span>
                                        <span className="font-bold text-neutral-800 dark:text-neutral-200 font-mono">
                                          {diag.bestScore !== undefined ? diag.bestScore.toFixed(4) : "0.0000"}
                                        </span>
                                      </div>
                                      <div className="flex items-center justify-between">
                                        <span className="text-neutral-500">차순위 유사도 점수 (Second-Best Score):</span>
                                        <span className="font-bold text-neutral-500 font-mono">
                                          {diag.secondBestScore !== undefined ? diag.secondBestScore.toFixed(4) : "0.0000"}
                                        </span>
                                      </div>
                                      <div className="flex items-center justify-between">
                                        <span className="text-neutral-500">LCS 유사도 (LCS Similarity):</span>
                                        <span className="font-bold text-neutral-800 dark:text-neutral-200 font-mono">
                                          {diag.lcsSimilarity !== undefined ? diag.lcsSimilarity.toFixed(4) : "0.0000"}
                                        </span>
                                      </div>
                                      <div className="flex items-center justify-between">
                                        <span className="text-neutral-500">레벤슈타인 유사도 (Levenshtein):</span>
                                        <span className="font-bold text-neutral-800 dark:text-neutral-200 font-mono">
                                          {diag.levenshteinSimilarity !== undefined ? diag.levenshteinSimilarity.toFixed(4) : "0.0000"}
                                        </span>
                                      </div>
                                      <div className="flex items-center justify-between">
                                        <span className="text-neutral-500">차순위 편차 (Second-Best Gap):</span>
                                        <span className="font-bold text-neutral-800 dark:text-neutral-200 font-mono">
                                          {diag.secondBestGap !== undefined ? diag.secondBestGap.toFixed(4) : "0.0000"}
                                        </span>
                                      </div>
                                    </div>

                                    <div className="space-y-1.5">
                                      <div className="flex items-center justify-between">
                                        <span className="text-neutral-500">최상위 관리자 영문 국적명:</span>
                                        <span className="font-semibold text-neutral-700 dark:text-neutral-300 font-mono">
                                          {diag.bestAdminEnglishName || "None"}
                                        </span>
                                      </div>
                                      <div className="flex items-center justify-between">
                                        <span className="text-neutral-500">선택된 관리자 설정 항목:</span>
                                        <span className="font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-1.5 py-0.5 rounded">
                                          {diag.matchedAdminEntry || "(없음)"}
                                        </span>
                                      </div>
                                      <div className="flex items-center justify-between">
                                        <span className="text-neutral-500">DB 저장 값 (Exact Stored Form Value):</span>
                                        <span className="font-bold text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/40 px-1.5 py-0.5 rounded">
                                          {diag.exactStoredFormValue || "(변경 없음)"}
                                        </span>
                                      </div>
                                      <div className="flex items-center justify-between">
                                        <span className="text-neutral-500">UI 화면 레이블 (Displayed Form Label):</span>
                                        <span className="font-bold text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/40 px-1.5 py-0.5 rounded">
                                          {diag.displayedFormLabel || "(없음)"}
                                        </span>
                                      </div>
                                    </div>
                                  </div>

                                  {diag.failureReason && (
                                    <div className="text-[10px] text-rose-600 dark:text-rose-400 font-medium flex items-center gap-1.5">
                                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                                      <span>오류/미매칭 사유 (Rejection Reason): {diag.failureReason}</span>
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          }

                          if (field.key === "issueDate") {
                            return (
                              <div key={field.key} className="md:col-span-2 p-4 bg-white dark:bg-neutral-900 border border-neutral-200/60 dark:border-neutral-800/80 rounded-xl space-y-4">
                                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between border-b border-neutral-100 dark:border-neutral-800 pb-2 gap-2">
                                  <span className="text-xs font-bold text-blue-600 dark:text-blue-400 flex items-center gap-1.5">
                                    <Sparkles className="w-3.5 h-3.5" />
                                    {field.label} - 고도화 영역 탐색 진단
                                  </span>
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400">
                                      Source Dimensions: {diag.cropDimensions?.width} × {diag.cropDimensions?.height}
                                    </span>
                                    <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-blue-50 dark:bg-blue-950/30 text-blue-600 dark:text-blue-400 font-mono">
                                      Layout: {diag.layoutVersion}
                                    </span>
                                  </div>
                                </div>

                                {/* Anchor and Search Region Details */}
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                                  <div className="p-3 rounded-lg bg-neutral-50 dark:bg-neutral-950/20 border border-neutral-200/50 dark:border-neutral-800 space-y-1">
                                    <div className="font-bold text-neutral-700 dark:text-neutral-300">기준 앵커 영역 (Saved Anchor)</div>
                                    <div className="space-y-1 text-[10px] font-mono text-neutral-500">
                                      {diag.savedAnchorPixels ? (
                                        <div>
                                          <span className="font-semibold text-blue-600 dark:text-blue-400">Pixels:</span> X: {diag.savedAnchorPixels.x} px, Y: {diag.savedAnchorPixels.y} px, W: {diag.savedAnchorPixels.width} px, H: {diag.savedAnchorPixels.height} px
                                        </div>
                                      ) : diag.savedAnchorRegion && diag.savedAnchorRegion.x > 1 ? (
                                        <div>
                                          <span className="font-semibold text-blue-600 dark:text-blue-400">Pixels (fallback):</span> X: {diag.savedAnchorRegion.x} px, Y: {diag.savedAnchorRegion.y} px, W: {diag.savedAnchorRegion.width} px, H: {diag.savedAnchorRegion.height} px
                                        </div>
                                      ) : null}
                                      {diag.savedAnchorPercentages ? (
                                        <div>
                                          <span className="font-semibold text-emerald-600 dark:text-emerald-400">Percent:</span> X: {(diag.savedAnchorPercentages.x * 100).toFixed(1)}%, Y: {(diag.savedAnchorPercentages.y * 100).toFixed(1)}%, W: {(diag.savedAnchorPercentages.width * 100).toFixed(1)}%, H: {(diag.savedAnchorPercentages.height * 100).toFixed(1)}%
                                        </div>
                                      ) : diag.savedAnchorRegion && diag.savedAnchorRegion.x <= 1 ? (
                                        <div>
                                          <span className="font-semibold text-emerald-600 dark:text-emerald-400">Percent (fallback):</span> X: {(diag.savedAnchorRegion.x * 100).toFixed(1)}%, Y: {(diag.savedAnchorRegion.y * 100).toFixed(1)}%, W: {(diag.savedAnchorRegion.width * 100).toFixed(1)}%, H: {(diag.savedAnchorRegion.height * 100).toFixed(1)}%
                                        </div>
                                      ) : null}
                                      <div>
                                        <span className="font-semibold text-neutral-600 dark:text-neutral-400">Source Format:</span> <span className="capitalize">{diag.coordinateSourceFormat || "Unknown"}</span>
                                      </div>
                                    </div>
                                  </div>

                                  <div className="p-3 rounded-lg bg-neutral-50 dark:bg-neutral-950/20 border border-neutral-200/50 dark:border-neutral-800 space-y-1">
                                    <div className="font-bold text-purple-700 dark:text-purple-400">확장 탐색 영역 (Expanded Search 35%×60%)</div>
                                    <div className="space-y-1 text-[10px] font-mono text-purple-600 dark:text-purple-400">
                                      {diag.expandedSearchPixels ? (
                                        <div>
                                          <span className="font-semibold text-purple-600">Pixels:</span> X: {diag.expandedSearchPixels.x} px, Y: {diag.expandedSearchPixels.y} px, W: {diag.expandedSearchPixels.width} px, H: {diag.expandedSearchPixels.height} px
                                        </div>
                                      ) : null}
                                      {diag.expandedSearchPercentages ? (
                                        <div>
                                          <span className="font-semibold text-fuchsia-600">Percent:</span> X: {(diag.expandedSearchPercentages.x * 100).toFixed(1)}%, Y: {(diag.expandedSearchPercentages.y * 100).toFixed(1)}%, W: {(diag.expandedSearchPercentages.width * 100).toFixed(1)}%, H: {(diag.expandedSearchPercentages.height * 100).toFixed(1)}%
                                        </div>
                                      ) : diag.expandedSearchRegion ? (
                                        <div>
                                          <span className="font-semibold text-fuchsia-600">Percent (fallback):</span> X: {(diag.expandedSearchRegion.x * 100).toFixed(1)}%, Y: {(diag.expandedSearchRegion.y * 100).toFixed(1)}%, W: {(diag.expandedSearchRegion.width * 100).toFixed(1)}%, H: {(diag.expandedSearchRegion.height * 100).toFixed(1)}%
                                        </div>
                                      ) : null}
                                      <div>
                                        <span className="font-semibold text-neutral-600 dark:text-neutral-400">Image Size:</span> {diag.preparedImageDimensions ? `${diag.preparedImageDimensions.width} × ${diag.preparedImageDimensions.height} px` : "Unknown"}
                                      </div>
                                      {diag.invalidRegionRejectionReason && diag.invalidRegionRejectionReason !== "None" && (
                                        <div className="text-red-500 font-semibold mt-1">
                                          Rejection: {diag.invalidRegionRejectionReason}
                                        </div>
                                      )}
                                    </div>
                                  </div>
                                </div>

                                {/* Stage-Based Multi-Pass Execution (Stage 1 / Stage 2) */}
                                <div className="p-3.5 rounded-lg bg-blue-50/20 dark:bg-blue-950/10 border border-blue-200/50 dark:border-blue-900/40 space-y-3 text-xs">
                                  <div className="flex items-center justify-between border-b border-blue-100 dark:border-blue-900/35 pb-2">
                                    <span className="font-bold text-blue-700 dark:text-blue-400 flex items-center gap-1.5">
                                      <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                                      2단계 발급일자 다각도 시퀀스 진단 (Stage-Based Sequence)
                                    </span>
                                    <span className="px-2 py-0.5 text-[10px] font-extrabold rounded bg-blue-600 text-white font-mono uppercase tracking-wider">
                                      Engine: {diag.engineVersion || "issue-date-tight-first-v1"}
                                    </span>
                                  </div>

                                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    {/* Stage 1 Section */}
                                    <div className="space-y-2 md:border-r border-neutral-200/50 dark:border-neutral-800/50 md:pr-4">
                                      <div className="flex items-center justify-between">
                                        <span className="font-bold text-neutral-800 dark:text-neutral-200">1단계: 정밀 안착형 (Stage 1)</span>
                                        <span className={`px-1.5 py-0.2 text-[9px] font-bold rounded ${diag.stage1Executed ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-400" : "bg-neutral-100 text-neutral-500"}`}>
                                          {diag.stage1Executed ? "실행됨" : "대기"}
                                        </span>
                                      </div>
                                      <div className="space-y-1 text-[10px] text-neutral-600 dark:text-neutral-400">
                                        {diag.stage1CropRect && (
                                          <div>
                                            <span className="font-semibold text-neutral-500">정밀 5% 세로 패딩 영역:</span> <code className="font-mono bg-neutral-100 dark:bg-neutral-950 px-1 py-0.2 rounded">X:{diag.stage1CropRect.x}, Y:{diag.stage1CropRect.y}, W:{diag.stage1CropRect.width}, H:{diag.stage1CropRect.height}</code>
                                          </div>
                                        )}
                                        <div>
                                          <span className="font-semibold text-neutral-500">1단계 조기 정합 성공 (Early Return):</span> <span className={`font-bold ${diag.stage1ReturnedEarly ? "text-emerald-600" : "text-rose-500"}`}>{diag.stage1ReturnedEarly ? "YES (즉시 반환됨)" : "NO (실패/미정합)"}</span>
                                        </div>
                                        <div>
                                          <span className="font-semibold text-neutral-500">선택된 1단계 후보:</span> <code className="font-mono bg-neutral-100 dark:bg-neutral-950 px-1 py-0.2 rounded">{diag.stage1SelectedCandidate || "None"}</code>
                                        </div>
                                        {diag.stage1ParsedCandidates && diag.stage1ParsedCandidates.length > 0 && (
                                          <div>
                                            <span className="font-semibold text-neutral-500">1단계 검출 파싱값 목록:</span> <code className="font-mono bg-emerald-50 dark:bg-emerald-950/20 text-emerald-600 dark:text-emerald-400 px-1 py-0.2 rounded">{JSON.stringify(diag.stage1ParsedCandidates)}</code>
                                          </div>
                                        )}
                                      </div>
                                    </div>

                                    {/* Stage 2 Section */}
                                    <div className="space-y-2">
                                      <div className="flex items-center justify-between">
                                        <span className="font-bold text-neutral-800 dark:text-neutral-200">2단계: 35%×60% 다방향 영역 확장 (Stage 2)</span>
                                        <span className={`px-1.5 py-0.2 text-[9px] font-bold rounded ${diag.stage2Executed ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-400" : "bg-neutral-100 text-neutral-500"}`}>
                                          {diag.stage2Executed ? "실행됨" : "건너뜀"}
                                        </span>
                                      </div>
                                      <div className="space-y-1 text-[10px] text-neutral-600 dark:text-neutral-400">
                                        <div>
                                          <span className="font-semibold text-neutral-500">2단계 실행 여부:</span> <span className={`font-bold ${diag.stage2Executed ? "text-amber-600" : "text-neutral-500"}`}>{diag.stage2Executed ? "YES" : "NO"}</span>
                                        </div>
                                        <div>
                                          <span className="font-semibold text-neutral-500">확장 크기 기준:</span> 35% 가로 확장, 60% 세로 확장
                                        </div>
                                      </div>
                                    </div>
                                  </div>

                                  <div className="border-t border-blue-100 dark:border-blue-900/35 pt-2 flex flex-col sm:flex-row sm:items-center justify-between text-[11px] gap-2">
                                    <div>
                                      <span className="text-neutral-500">최종 결정 스테이지 (Selected Stage):</span> <span className="font-extrabold text-blue-700 dark:text-blue-400 bg-blue-100/50 dark:bg-blue-900/40 px-2 py-0.5 rounded">{diag.finalSelectedStage || "None"}</span>
                                    </div>
                                    <div>
                                      <span className="text-neutral-500">결정 발급일자:</span> <span className="font-extrabold text-emerald-600 bg-emerald-100/50 dark:bg-emerald-950/30 px-2 py-0.5 rounded font-mono">{diag.finalDate || "(없음)"}</span>
                                    </div>
                                  </div>
                                </div>

                                {/* Detected Text Lines */}
                                <div className="space-y-1.5 text-xs">
                                  <div className="font-bold text-neutral-700 dark:text-neutral-300 flex items-center gap-1.5">
                                    <span>검출된 가로 텍스트 라인 후보 ({diag.detectedTextLines?.length || 0}개)</span>
                                    <span className="text-[10px] font-normal text-neutral-400">(앵커 수직 센터 거리순 정렬)</span>
                                  </div>
                                  <div className="flex flex-wrap gap-2">
                                    {diag.detectedTextLines && diag.detectedTextLines.length > 0 ? (
                                      diag.detectedTextLines.map((line: any, idx: number) => (
                                        <div key={idx} className="px-2 py-1 rounded bg-blue-50/60 dark:bg-blue-950/20 border border-blue-100 dark:border-blue-900/40 text-[10px] font-mono text-neutral-600 dark:text-neutral-400">
                                          Line {idx + 1}: [X: {(line.x * 100).toFixed(1)}%, Y: {(line.y * 100).toFixed(1)}%, W: {(line.width * 100).toFixed(1)}%]
                                        </div>
                                      ))
                                    ) : (
                                      <div className="text-[10px] text-neutral-400 italic">가로 텍스트 라인이 검출되지 않았습니다.</div>
                                    )}
                                  </div>
                                </div>

                                {/* Segmented Character Fallback Details */}
                                {diag.assembled8DigitValue && (
                                  <div className="p-3 rounded-lg bg-amber-50/30 dark:bg-amber-950/10 border border-amber-200/50 dark:border-amber-900/30 space-y-2 text-xs">
                                    <div className="font-bold text-amber-700 dark:text-amber-400 flex items-center gap-1">
                                      <span>세그먼트 문자 역방향 분석 (Segmented-Digit Fallback)</span>
                                      <span className="px-1.5 py-0.2 text-[9px] font-bold rounded bg-amber-100 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400">
                                        8자 검출 성공
                                      </span>
                                    </div>
                                    
                                    <div className="flex items-center gap-1.5">
                                      {diag.eachDigitOcrResult?.map((digit: any, idx: number) => (
                                        <div key={idx} className="flex flex-col items-center justify-center w-8 h-10 rounded border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 font-mono">
                                          <span className="text-sm font-bold text-neutral-800 dark:text-neutral-200">{digit.text}</span>
                                          <span className="text-[8px] text-neutral-400">{Math.round(digit.confidence)}%</span>
                                        </div>
                                      ))}
                                    </div>
                                    <div className="text-[10px] text-neutral-500 font-mono">
                                      조합된 8자리 문자열: <span className="font-bold text-amber-600 dark:text-amber-400">{diag.assembled8DigitValue}</span>
                                    </div>
                                  </div>
                                )}

                                {/* Candidate Cards */}
                                <div className="space-y-1.5">
                                  <div className="font-bold text-neutral-700 dark:text-neutral-300 text-xs">개별 다각도 후보 분석 결과</div>
                                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                    {diag.candidates?.map((candidate: any, cIdx: number) => {
                                      const isSelected = diag.selectedCandidate === candidate.name;
                                      return (
                                        <div key={candidate.name ? `cand-3-${candidate.name}-${cIdx}` : `cand-3-${cIdx}`} className={`p-2.5 rounded-lg border text-xs space-y-2 transition-all ${
                                          isSelected 
                                            ? "border-emerald-500 bg-emerald-50/25 dark:bg-emerald-950/10" 
                                            : "border-neutral-200 dark:border-neutral-800 bg-neutral-50/50 dark:bg-neutral-800/20"
                                        }`}>
                                          <div className="flex items-center justify-between">
                                            <span className="font-bold text-[11px] truncate" title={candidate.label}>{candidate.label}</span>
                                            {isSelected && (
                                              <span className="px-1 py-0.2 text-[8px] font-bold rounded bg-emerald-500 text-white shrink-0">
                                                선택됨
                                              </span>
                                            )}
                                          </div>

                                          {/* Render preprocessed candidate preview image */}
                                          {candidate.previewUrl && (
                                            <div className="aspect-[4/1] w-full bg-neutral-100 dark:bg-neutral-950 rounded border border-neutral-200/50 dark:border-neutral-800 overflow-hidden flex items-center justify-center p-1">
                                              <img 
                                                referrerPolicy="no-referrer"
                                                src={candidate.previewUrl} 
                                                alt={candidate.label} 
                                                className="max-w-full max-h-full object-contain filter dark:invert" 
                                              />
                                            </div>
                                          )}

                                          <div className="space-y-1">
                                            <div>
                                              <span className="text-[9px] text-neutral-400 font-semibold block">인식 결과 (Raw)</span>
                                              <code className="block px-1 py-0.5 bg-neutral-100 dark:bg-neutral-950 rounded text-[10px] truncate font-mono">
                                                {candidate.rawText || "(Empty)"}
                                              </code>
                                            </div>
                                            <div>
                                              <span className="text-[9px] text-neutral-400 font-semibold block">파싱값</span>
                                              <code className="block px-1 py-0.5 bg-neutral-100 dark:bg-neutral-950 rounded text-[10px] font-bold text-blue-600 dark:text-blue-400 font-mono">
                                                {candidate.parsedValue || "(None)"}
                                              </code>
                                            </div>
                                            <div className="flex justify-between items-center text-[9px] text-neutral-400">
                                              <span>신뢰도</span>
                                              <span className="font-bold">{Math.round(candidate.confidence)}%</span>
                                            </div>
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                </div>

                                {/* Final decision block */}
                                <div className="bg-neutral-100/55 dark:bg-neutral-950/40 p-2.5 rounded-lg text-xs space-y-1.5 border border-neutral-200/50 dark:border-neutral-800/50">
                                  <div className="flex items-center justify-between">
                                    <span className="text-neutral-500 font-medium">최종 검출 및 발급일자:</span>
                                    <span className="font-bold text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/40 px-1.5 py-0.5 rounded font-mono">
                                      {diag.parsedValue || "(없음)"}
                                    </span>
                                  </div>
                                  <div className="flex items-center justify-between">
                                    <span className="text-neutral-500 font-medium">선택된 최적 알고리즘:</span>
                                    <span className="font-semibold text-neutral-700 dark:text-neutral-300">
                                      {diag.selectedCandidateLabel || "None"}
                                    </span>
                                  </div>
                                  {diag.failureReason && (
                                    <div className="text-[10px] text-rose-600 dark:text-rose-400 font-medium flex items-center gap-1.5 border-t border-neutral-200/40 dark:border-neutral-800/40 pt-1.5 mt-1">
                                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                                      <span>분석 상태: {diag.failureReason}</span>
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          }

                          if (field.key === "alienRegistrationNumber") {
                            return (
                              <div key={field.key} className="md:col-span-2 p-4 bg-white dark:bg-neutral-900 border border-neutral-200/60 dark:border-neutral-800/80 rounded-xl space-y-3">
                                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between border-b border-neutral-100 dark:border-neutral-800 pb-2 gap-2">
                                  <span className="text-xs font-bold text-blue-600 dark:text-blue-400 flex items-center gap-1.5">
                                    <Sparkles className="w-3.5 h-3.5" />
                                    {field.label}
                                  </span>
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400">
                                      Source Dimensions: {diag.cropDimensions?.width} × {diag.cropDimensions?.height}
                                    </span>
                                    {diag.paddedCropCoordinates && (
                                      <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-purple-50 dark:bg-purple-950/30 text-purple-600 dark:text-purple-400 font-mono">
                                        Padded Crop: X: {diag.paddedCropCoordinates.x}, Y: {diag.paddedCropCoordinates.y} ({diag.paddedCropDimensions?.width} × {diag.paddedCropDimensions?.height})
                                      </span>
                                    )}
                                  </div>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                  {diag.candidates?.map((candidate: any, cIdx: number) => {
                                    const isSelected = diag.selectedCandidate === candidate.name;
                                    return (
                                      <div key={candidate.name ? `cand-${cIdx}-${candidate.name}` : `cand-${cIdx}`} className={`p-2.5 rounded-lg border text-xs space-y-2 transition-all ${
                                        isSelected 
                                          ? "border-emerald-500 bg-emerald-50/25 dark:bg-emerald-950/10" 
                                          : "border-neutral-200 dark:border-neutral-800 bg-neutral-50/50 dark:bg-neutral-800/20"
                                      }`}>
                                        <div className="flex items-center justify-between">
                                          <span className="font-bold text-[11px] truncate" title={candidate.label}>{candidate.label}</span>
                                          {isSelected && (
                                            <span className="px-1 py-0.2 text-[8px] font-bold rounded bg-emerald-500 text-white shrink-0">
                                              선택됨
                                            </span>
                                          )}
                                        </div>

                                        {/* Render preprocessed candidate preview image */}
                                        {candidate.previewUrl && (
                                          <div className="aspect-[4/1] w-full bg-neutral-100 dark:bg-neutral-950 rounded border border-neutral-200/50 dark:border-neutral-800 overflow-hidden flex items-center justify-center p-1">
                                            <img 
                                              referrerPolicy="no-referrer"
                                              src={candidate.previewUrl} 
                                              alt={candidate.label} 
                                              className="max-w-full max-h-full object-contain filter dark:invert" 
                                            />
                                          </div>
                                        )}

                                        <div className="space-y-1">
                                          <div>
                                            <span className="text-[9px] text-neutral-400 font-semibold block">인식 결과 (Raw)</span>
                                            <code className="block px-1 py-0.5 bg-neutral-100 dark:bg-neutral-950 rounded text-[10px] truncate">
                                              {candidate.rawText || "(Empty)"}
                                            </code>
                                          </div>
                                          <div>
                                            <span className="text-[9px] text-neutral-400 font-semibold block">파싱값</span>
                                            <code className="block px-1 py-0.5 bg-neutral-100 dark:bg-neutral-950 rounded text-[10px] font-bold text-blue-600 dark:text-blue-400">
                                              {candidate.parsedValue || "(None)"}
                                            </code>
                                          </div>
                                          <div className="flex justify-between items-center text-[9px] text-neutral-400">
                                            <span>신뢰도</span>
                                            <span className="font-bold">{Math.round(candidate.confidence)}%</span>
                                          </div>
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>

                                <div className="bg-neutral-100/55 dark:bg-neutral-950/40 p-2.5 rounded-lg text-xs space-y-1.5 border border-neutral-200/50 dark:border-neutral-800/50">
                                  <div className="flex items-center justify-between">
                                    <span className="text-neutral-500">최종 파싱된 값:</span>
                                    <span className="font-bold text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/40 px-1.5 py-0.5 rounded font-mono">
                                      {diag.parsedValue || "(없음)"}
                                    </span>
                                  </div>
                                  <div className="flex items-center justify-between">
                                    <span className="text-neutral-500">선택된 후보:</span>
                                    <span className="font-semibold text-neutral-700 dark:text-neutral-300">
                                      {diag.selectedCandidateLabel || "None"}
                                    </span>
                                  </div>
                                  {diag.failureReason && (
                                    <div className="text-[10px] text-rose-600 dark:text-rose-400 font-medium flex items-center gap-1.5 border-t border-neutral-200/40 dark:border-neutral-800/40 pt-1.5 mt-1">
                                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                                      <span>오류/경고: {diag.failureReason}</span>
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          }

                          return (
                            <div key={field.key} className="p-3 bg-white dark:bg-neutral-900 border border-neutral-200/60 dark:border-neutral-800/80 rounded-xl space-y-2">
                              <div className="flex items-center justify-between">
                                <span className="text-xs font-bold text-neutral-800 dark:text-neutral-200">{field.label}</span>
                                <div className="flex items-center gap-1.5">
                                  <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400">
                                    신뢰도: {Math.round(diag.confidence)}%
                                  </span>
                                  {diag.error || diag.failureReason ? (
                                    <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-rose-50 dark:bg-rose-950/30 text-rose-600 dark:text-rose-400">
                                      미달/경고
                                    </span>
                                  ) : (
                                    <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400">
                                      성공
                                    </span>
                                  )}
                                </div>
                              </div>
                              <div className="space-y-1.5 text-xs">
                                <div>
                                  <span className="text-[10px] font-bold text-neutral-400 block">Raw OCR Text</span>
                                  <div className="p-1.5 bg-neutral-50 dark:bg-neutral-950 rounded border border-neutral-100 dark:border-neutral-800 font-mono text-[11px] text-neutral-600 dark:text-neutral-300 break-words whitespace-pre-wrap">
                                    {diag.rawText || <span className="text-neutral-400 italic">(Empty)</span>}
                                  </div>
                                </div>
                                <div>
                                  <span className="text-[10px] font-bold text-neutral-400 block">Parsed & Normalized Value</span>
                                  <div className="p-1.5 bg-neutral-50 dark:bg-neutral-950 rounded border border-neutral-100 dark:border-neutral-800 font-mono text-[11px] text-neutral-800 dark:text-neutral-200 break-words">
                                    {diag.parsedValue || <span className="text-neutral-400 italic">(Empty)</span>}
                                  </div>
                                </div>

                                {diag.cropPreviewUrl && (
                                  <div className="space-y-1">
                                    <span className="text-[10px] font-bold text-neutral-400 block">Crop Preview Image</span>
                                    <div className="aspect-[4/1] w-full bg-neutral-100 dark:bg-neutral-950 rounded border border-neutral-200/50 dark:border-neutral-800 overflow-hidden flex items-center justify-center p-1">
                                      <img 
                                        referrerPolicy="no-referrer"
                                        src={diag.cropPreviewUrl} 
                                        alt={`${field.label} Crop`} 
                                        className="max-w-full max-h-full object-contain filter dark:invert" 
                                      />
                                    </div>
                                  </div>
                                )}

                                {diag.layoutVersion && (
                                  <div className="grid grid-cols-2 gap-2 pt-1.5 border-t border-neutral-100 dark:border-neutral-800/60 text-[10px]">
                                    <div>
                                      <span className="text-neutral-400 block">선택된 레이아웃</span>
                                      <span className="font-semibold text-neutral-700 dark:text-neutral-300">
                                        {diag.layoutVersion === "legacy" ? "구형 (Legacy)" : "신형 (Modern)"}
                                      </span>
                                    </div>
                                    <div>
                                      <span className="text-neutral-400 block">준비된 이미지 크기</span>
                                      <span className="font-semibold text-neutral-700 dark:text-neutral-300">{diag.preparedImageSize}</span>
                                    </div>
                                    <div>
                                      <span className="text-neutral-400 block">크롭 픽셀 좌표</span>
                                      <span className="font-semibold text-neutral-700 dark:text-neutral-300">
                                        X: {diag.cropCoordinates?.x}, Y: {diag.cropCoordinates?.y}
                                      </span>
                                    </div>
                                    <div>
                                      <span className="text-neutral-400 block">크롭 크기 (가로x세로)</span>
                                      <span className="font-semibold text-neutral-700 dark:text-neutral-300">
                                        {diag.cropDimensions?.width} × {diag.cropDimensions?.height}
                                      </span>
                                    </div>
                                  </div>
                                )}

                                {(diag.error || diag.failureReason) && (
                                  <div className="text-[10px] text-rose-600 dark:text-rose-400 font-medium flex items-center gap-1 mt-1">
                                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                                    <span>실패 사유: {diag.failureReason || diag.error}</span>
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-neutral-100 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900/50 flex justify-between items-center gap-2">
          {step === "selection" ? (
            <>
              {/* File selection step actions */}
              <div></div> {/* Left spacer */}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => runFastGeminiOcrPipeline()}
                  disabled={(!frontFile && !backFile) || isSubmitting || isLocalOcrRunning || prepOcrState === "recognizing" || frontPdfLoading || backPdfLoading}
                  className="px-5 py-2.5 text-sm font-bold text-white bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 rounded-xl disabled:opacity-50 inline-flex items-center gap-1.5 shadow-md transition-all cursor-pointer"
                >
                  {isLocalOcrRunning ? (
                    <>
                      <Loader2 size={16} className="animate-spin text-white" />
                      <span>AI 분석 중...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles size={16} className="text-amber-300 fill-amber-300" />
                      <span>⚡ 초고속 AI OCR 분석</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleSelectionSave}
                  disabled={(!frontFile && !backFile) || isSubmitting || isLocalOcrRunning || prepOcrState === "recognizing" || frontPdfLoading || backPdfLoading}
                  className="px-6 py-2.5 text-sm font-bold text-neutral-700 dark:text-neutral-200 bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 rounded-xl disabled:opacity-50 shadow-xs inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Save size={16} />
                  저장
                </button>
              </div>
            </>
          ) : (
            <>
              {/* Review step actions */}
              <button
                type="button"
                onClick={() => setStep("selection")}
                disabled={isSubmitting}
                className="px-4 py-2.5 text-sm font-bold text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-xl inline-flex items-center gap-1.5 transition-colors"
              >
                <ArrowLeft size={16} />
                이전
              </button>
              
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => runFastGeminiOcrPipeline()}
                  disabled={isSubmitting || isLocalOcrRunning}
                  className="px-4 py-2.5 text-sm font-bold text-white bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 rounded-xl inline-flex items-center gap-1.5 shadow-sm transition-all cursor-pointer disabled:opacity-50"
                >
                  <RotateCw size={16} className={isLocalOcrRunning ? "animate-spin" : ""} />
                  <span>⚡ AI 다시 인식</span>
                </button>
                <button
                  type="button"
                  onClick={handleReviewSave}
                  disabled={isSubmitting}
                  className="px-6 py-2.5 text-sm font-bold text-white bg-blue-600 rounded-xl hover:bg-blue-700 shadow-sm inline-flex items-center gap-1.5 transition-colors"
                >
                  <Save size={16} />
                  저장
                </button>
              </div>
            </>
          )}
        </div>
      </motion.div>

      {showConfirmClose && (
        <div className="absolute inset-0 z-[300] bg-black/70 flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-white dark:bg-neutral-900 rounded-2xl shadow-xl p-6 max-w-sm w-full space-y-4 border border-neutral-100 dark:border-neutral-800 text-center"
          >
            <h3 className="text-base font-bold text-neutral-900 dark:text-neutral-100">
              저장하지 않고 닫으시겠습니까?
            </h3>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 leading-relaxed">
              선택한 파일과 인식 결과는 저장되지 않습니다.
            </p>
            <div className="flex gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowConfirmClose(false);
                }}
                className="flex-1 py-2 text-xs font-semibold text-neutral-600 dark:text-neutral-400 bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 rounded-xl transition"
              >
                아니오
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowConfirmClose(false);
                  onClose();
                }}
                className="flex-1 py-2 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-xl transition shadow-xs"
              >
                예, 닫습니다
              </button>
            </div>
          </motion.div>
        </div>
      )}

      {/* Manual Perspective Correction Overlay */}
      {manualCorrectionState && (
        <div 
          className="fixed inset-0 z-[450] bg-black/95 flex flex-col items-center justify-between p-6 select-none"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="w-full max-w-4xl flex items-center justify-between text-white pb-4 border-b border-neutral-800">
            <div>
              <h3 className="text-lg font-bold">등록증 영역 수동 지정</h3>
              <p className="text-xs text-neutral-400 mt-1">
                등록증의 네 모서리를 드래그하여 정확하게 맞추어 주세요. (1: 좌상, 2: 우상, 3: 우하, 4: 좌하)
              </p>
            </div>
            <button
              type="button"
              onClick={() => setManualCorrectionState(null)}
              className="p-2 text-neutral-400 hover:text-white rounded-lg transition-colors bg-neutral-900"
              title="취소"
            >
              <X size={20} />
            </button>
          </div>

          {/* Interactive Workspace */}
          <div className="flex-1 w-full flex items-center justify-center p-4 min-h-0">
            <div 
              ref={containerRef}
              onMouseDown={handleContainerPointerDown}
              onTouchStart={handleContainerPointerDown}
              className={`relative inline-block max-w-full max-h-[65vh] border border-neutral-800 rounded shadow-2xl bg-neutral-950 overflow-hidden ${activeCornerIdx !== null ? 'cursor-crosshair' : ''}`}
            >
              <img
                src={manualCorrectionState.originalUrl}
                alt="Original for manual correction"
                className="max-w-full max-h-[65vh] object-contain pointer-events-none select-none"
                onLoad={(e) => {
                  const img = e.currentTarget;
                  setImageDisplaySize({ width: img.clientWidth, height: img.clientHeight });
                }}
              />
              {/* Draggable lines and polygon overlay */}
              {imageDisplaySize.width > 0 && (
                <svg
                  className="absolute top-0 left-0 w-full h-full pointer-events-none"
                  style={{ width: imageDisplaySize.width, height: imageDisplaySize.height }}
                >
                  <polygon
                    points={manualCorners
                      .map(c => `${c.x * imageDisplaySize.width},${c.y * imageDisplaySize.height}`)
                      .join(" ")}
                    fill="rgba(59, 130, 246, 0.15)"
                    stroke={activeCornerIdx !== null ? "#f59e0b" : "#3b82f6"}
                    strokeWidth="2.5"
                    strokeDasharray="4 4"
                  />
                </svg>
              )}

              {/* Touch/Mouse handles at corners */}
              {imageDisplaySize.width > 0 && manualCorners.map((corner, idx) => (
                <div
                  key={idx}
                  className={`absolute w-8 h-8 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 ${
                    idx === activeCornerIdx 
                      ? 'border-amber-400 bg-amber-500 ring-4 ring-amber-500/30 animate-pulse' 
                      : 'border-white bg-blue-600 hover:bg-blue-500'
                  } shadow-xl cursor-grab active:cursor-grabbing flex items-center justify-center pointer-events-auto`}
                  style={{
                    left: `${corner.x * 100}%`,
                    top: `${corner.y * 100}%`,
                  }}
                  onMouseDown={(e) => handleCornerDragStart(idx, e)}
                  onTouchStart={(e) => handleCornerDragStart(idx, e)}
                >
                  <div className={`w-3.5 h-3.5 bg-white rounded-full flex items-center justify-center text-[8px] font-bold ${
                    idx === activeCornerIdx ? 'text-amber-600' : 'text-blue-600'
                  } select-none`}>
                    {idx + 1}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Controls Footer */}
          <div className="w-full max-w-md flex gap-3 pt-4 border-t border-neutral-800">
            <button
              type="button"
              onClick={() => setManualCorrectionState(null)}
              className="flex-1 py-3 text-sm font-semibold text-neutral-300 hover:text-white bg-neutral-800 hover:bg-neutral-700 rounded-xl transition"
            >
              취소
            </button>
            <button
              type="button"
              onClick={handleApplyManualCorrection}
              className="flex-1 py-3 text-sm font-bold text-white bg-blue-600 hover:bg-blue-500 rounded-xl transition shadow-lg"
            >
              수동 보정 적용
            </button>
          </div>
        </div>
      )}

      {/* Image Zoom Modal */}
      {zoomedImage && (
        <div 
          className="fixed inset-0 z-[400] bg-black/90 flex flex-col items-center justify-center p-4"
          onClick={() => setZoomedImage(null)}
        >
          {/* Overlay & Rotation Toggle Controls */}
          <div 
            className="absolute top-4 left-4 z-20 bg-neutral-900/80 backdrop-blur-md border border-neutral-700/50 rounded-xl px-4 py-2 flex items-center gap-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={showOcrOverlay}
                onChange={(e) => setShowOcrOverlay(e.target.checked)}
                className="w-4 h-4 rounded border-neutral-600 bg-neutral-800 text-blue-500 focus:ring-blue-500/50 focus:ring-offset-0"
              />
              <span className="text-sm font-semibold text-neutral-200">
                OCR 인식 영역 표시
              </span>
            </label>

            <div className="h-4 w-px bg-neutral-700" />

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (zoomedImage.side === "front") setFrontRotation((prev) => (prev + 270) % 360);
                  else setBackRotation((prev) => (prev + 270) % 360);
                  setZoomedImage((prev) => prev ? { ...prev, rotation: ((prev.rotation || 0) + 270) % 360 } : null);
                }}
                className="px-2.5 py-1 text-xs font-semibold text-neutral-200 hover:bg-neutral-800 rounded-lg flex items-center gap-1 transition"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>↺ 90° 회전</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (zoomedImage.side === "front") setFrontRotation((prev) => (prev + 90) % 360);
                  else setBackRotation((prev) => (prev + 90) % 360);
                  setZoomedImage((prev) => prev ? { ...prev, rotation: ((prev.rotation || 0) + 90) % 360 } : null);
                }}
                className="px-2.5 py-1 text-xs font-semibold text-neutral-200 hover:bg-neutral-800 rounded-lg flex items-center gap-1 transition"
              >
                <RotateCw className="w-3.5 h-3.5" />
                <span>↻ 90° 회전</span>
              </button>
            </div>
          </div>

          <div 
            className="relative w-full h-full flex items-center justify-center p-8"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => setZoomedImage(null)}
              className="absolute top-4 right-4 p-2 text-white/70 hover:text-white bg-black/20 hover:bg-black/40 rounded-full transition-colors z-20"
              title="닫기 (ESC)"
            >
              <X size={24} />
            </button>
            
            <div className="relative inline-flex items-center justify-center max-w-full max-h-full">
              <img 
                src={zoomedImage.url} 
                alt="Zoomed Preview" 
                style={{ transform: `rotate(${zoomedImage.rotation ?? (zoomedImage.side === "front" ? frontRotation : backRotation)}deg)` }}
                className="max-w-[85vw] max-h-[80vh] object-contain select-none transition-transform duration-200"
                referrerPolicy="no-referrer"
              />
              {showOcrOverlay && getResidenceRegions(
                cardType === "overseas_korean_resident_card_yellow" ? "residence" : cardType === "permanent_resident_card_green" ? "permanent" : "registration",
                zoomedImage.side,
                layoutVersion
              ).map((region) => (
                <div
                  key={region.field}
                  className="absolute border-[2.5px] border-amber-400 bg-amber-400/10 pointer-events-none rounded-md"
                  style={{
                    left: `${region.x * 100}%`,
                    top: `${region.y * 100}%`,
                    width: `${region.width * 100}%`,
                    height: `${region.height * 100}%`,
                  }}
                >
                  <span className="absolute -top-6 left-0 bg-amber-500 text-black text-[10px] font-bold px-1.5 py-0.5 rounded whitespace-nowrap">
                    {REGION_LABELS[region.field] || region.field}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>,
    document.body
  );
}
