import React, { useState, useRef, useEffect, useMemo } from "react";
import {
  X,
  Upload,
  FileText,
  AlertCircle,
  Loader2,
  ArrowLeft,
  RotateCw,
  RotateCcw,
  Save,
  Plus,
  Trash2,
  AlertTriangle,
  Layers,
  RefreshCw,
} from "lucide-react";
import { motion } from "motion/react";
import { createPortal } from "react-dom";
import * as pdfjsLib from "pdfjs-dist";
// @ts-ignore
import pdfWorker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { useData } from "../../contexts/DataContext";
import { fetchOcrApi, getOcrAuthErrorMessage } from "../../utils/ocrApiClient";
import { OcrFieldLocation, normalizeBox2d } from "../../types/ocr";
import {
  OcrReviewSplitLayout,
  OcrReviewFooter,
  NoLocationBadge,
  OcrViewerImage,
  OcrHighlightBox,
} from "./OcrReviewSplitLayout";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker;

export type DetectedCardType = "외국인등록증" | "국내거소신고증" | "영주증" | "알 수 없음";
export type DetectedCardSide = "앞면" | "뒷면" | "앞뒤 모두";

export type ArcStatus =
  | "idle"
  | "selected"
  | "uploading"
  | "saved"
  | "upload_failed"
  | "recognizing"
  | "recognition_success"
  | "recognition_partial"
  | "recognition_failed"
  | "recognition_skipped"
  | "success"
  | "partial"
  | "failed"
  | "skipped";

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

export interface ResidenceCardSaveFileItem {
  file: File;
  docName: string;
  side: "front" | "back" | "both";
}

export interface ResidenceCardSaveMeta {
  detectedCardType: DetectedCardType;
  saveFiles: ResidenceCardSaveFileItem[];
  hasFront: boolean;
  hasBack: boolean;
}

export function getCardBaseDocName(cardType: DetectedCardType): string {
  switch (cardType) {
    case "외국인등록증":
      return "외국인등록증";
    case "국내거소신고증":
      return "거소증";
    case "영주증":
      return "영주증";
    default:
      return "신분증";
  }
}

export function buildCardSaveDocName(
  cardType: DetectedCardType,
  side: DetectedCardSide
): string {
  const base = getCardBaseDocName(cardType);
  if (side === "앞뒤 모두") return base;
  if (side === "앞면") return `${base}(앞면)`;
  return `${base}(뒷면)`;
}

function mapDetectedCardTypeToLegacy(
  cardType: DetectedCardType
): "alien_registration_card_blue" | "overseas_korean_resident_card_yellow" | "permanent_resident_card_green" {
  if (cardType === "국내거소신고증") return "overseas_korean_resident_card_yellow";
  if (cardType === "영주증") return "permanent_resident_card_green";
  return "alien_registration_card_blue";
}

function getFileExtension(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  return dot !== -1 ? fileName.substring(dot) : "";
}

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
          if (item.stayExpiryDate || item.stayEndDate) {
            parts.push(item.stayExpiryDate || item.stayEndDate);
          }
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
  clean = clean.replace(
    /^\d{4}[.\-\s]+[0-1]?\d[.\-\s]+[0-3]?\d[.\-\s]*(?:~[.\-\s]*(?:\d{4}[.\-\s]+[0-1]?\d[.\-\s]+[0-3]?\d[.\-\s]*)?)?/,
    ""
  );
  clean = clean.replace(/\s*\([^)]+\)\s*$/, "");
  return clean.trim();
}

// --- Exported utility functions preserved for ResidenceCardOcrRegionEditor & pipeline compatibility ---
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
        dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + 1);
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
  return (getLevenshteinSimilarity(s1, s2) + getBigramSimilarity(s1, s2)) / 2;
}

export function getLCSLength(s1: string, s2: string): number {
  const m = s1.length;
  const n = s2.length;
  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (s1[i - 1] === s2[j - 1]) dp[i][j] = dp[i - 1][j - 1] + 1;
      else dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
    }
  }
  return dp[m][n];
}

export function getLCSSimilarity(s1: string, s2: string): number {
  if (s1.length === 0 || s2.length === 0) return 0.0;
  return (2 * getLCSLength(s1, s2)) / (s1.length + s2.length);
}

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
  if (maxDim * scale > 2400) scale = 2400 / maxDim;
  if (scale < 1.0) scale = 1.0;

  const viewport = page.getViewport({ scale });
  const canvas = document.createElement("canvas");
  canvas.width = viewport.width;
  canvas.height = viewport.height;

  const context = canvas.getContext("2d");
  if (!context) throw new Error("Could not get canvas context");

  await page.render({ canvasContext: context, viewport } as any).promise;

  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((b) => resolve(b), "image/png");
  });
  if (!blob) throw new Error("Failed to convert canvas to blob");

  return { blob, width: viewport.width, height: viewport.height };
}

export async function detectAndCropCard(
  blob: Blob,
  isBackSide: boolean = false,
  preserveOrientation: boolean = false
): Promise<{ blob: Blob; isCropped: boolean }> {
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

      const bgColors: { r: number; g: number; b: number }[] = [];
      const corners = [
        0,
        (width - 1) * 4,
        (height - 1) * width * 4,
        ((height - 1) * width + width - 1) * 4,
      ];
      for (const c of corners) {
        if (data[c + 3] > 50) {
          bgColors.push({ r: data[c], g: data[c + 1], b: data[c + 2] });
        }
      }

      const threshold = 35;
      const rowProj = new Int32Array(height);
      const colProj = new Int32Array(width);

      for (let y = 0; y < height; y += 4) {
        for (let x = 0; x < width; x += 4) {
          const i = (y * width + x) * 4;
          const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
          if (a < 50) continue;
          if (r > 240 && g > 240 && b > 240) continue;

          let isBg = false;
          for (const bg of bgColors) {
            if (
              Math.abs(r - bg.r) < threshold &&
              Math.abs(g - bg.g) < threshold &&
              Math.abs(b - bg.b) < threshold
            ) {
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
      const ratio = shortSide > 0 ? longSide / shortSide : 0;
      const areaRatio = (cropW * cropH) / (width * height);

      if (
        minX >= maxX ||
        minY >= maxY ||
        shortSide < 100 ||
        ratio < 1.3 ||
        ratio > 1.9 ||
        areaRatio < 0.05
      ) {
        isCropped = false;
      }

      if (!isCropped) {
        return resolve({ blob, isCropped: false });
      }

      let shouldRotate = false;
      let rotateAngle = Math.PI / 2;
      if (!preserveOrientation) {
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
      }

      const margin = Math.max(10, Math.floor(longSide * 0.02));
      minX = Math.max(0, minX - margin);
      minY = Math.max(0, minY - margin);
      maxX = Math.min(width, maxX + margin);
      maxY = Math.min(height, maxY + margin);
      cropW = maxX - minX;
      cropH = maxY - minY;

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

      cropCanvas.toBlob(
        (b) => {
          if (b) resolve({ blob: b, isCropped });
          else reject(new Error("Failed to create blob from crop"));
        },
        "image/jpeg",
        0.95
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Failed to load image"));
    };
    img.src = url;
  });
}

async function safeCropCardForA4(blob: Blob, isBackSide: boolean): Promise<Blob> {
  try {
    const res = await detectAndCropCard(blob, isBackSide, true);
    if (res.isCropped && res.blob && res.blob.size > 0) {
      return res.blob;
    }
    return blob;
  } catch {
    return blob;
  }
}

async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  const res = await fetch(dataUrl);
  return await res.blob();
}

export async function composeA4(frontBlob: Blob | null, backBlob: Blob | null): Promise<File> {
  const A4_WIDTH = 1240;
  const A4_HEIGHT = 1754;
  const canvas = document.createElement("canvas");
  canvas.width = A4_WIDTH;
  canvas.height = A4_HEIGHT;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "white";
  ctx.fillRect(0, 0, A4_WIDTH, A4_HEIGHT);

  const loadImage = (blob: Blob): Promise<HTMLImageElement> =>
    new Promise((resolve, reject) => {
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("Failed to load image for composition"));
      };
      img.src = url;
    });

  const drawCentered = (
    img: HTMLImageElement,
    targetY: number,
    targetWidth: number,
    targetHeight: number
  ) => {
    const scale = Math.min(targetWidth / img.width, targetHeight / img.height);
    const w = img.width * scale;
    const h = img.height * scale;
    const x = (A4_WIDTH - w) / 2;
    const y = targetY - h / 2;
    ctx.drawImage(img, x, y, w, h);
  };

  const SLOT_HEIGHT = A4_HEIGHT / 2;
  const MAX_CROP_WIDTH = A4_WIDTH * 0.8;
  const MAX_CROP_HEIGHT = SLOT_HEIGHT * 0.8;

  if (frontBlob && backBlob) {
    const frontImg = await loadImage(frontBlob);
    const backImg = await loadImage(backBlob);
    drawCentered(frontImg, SLOT_HEIGHT / 2, MAX_CROP_WIDTH, MAX_CROP_HEIGHT);
    drawCentered(backImg, SLOT_HEIGHT + SLOT_HEIGHT / 2, MAX_CROP_WIDTH, MAX_CROP_HEIGHT);
  } else if (frontBlob) {
    const frontImg = await loadImage(frontBlob);
    drawCentered(frontImg, A4_HEIGHT / 2, MAX_CROP_WIDTH, MAX_CROP_HEIGHT * 1.5);
  } else if (backBlob) {
    const backImg = await loadImage(backBlob);
    drawCentered(backImg, A4_HEIGHT / 2, MAX_CROP_WIDTH, MAX_CROP_HEIGHT * 1.5);
  }

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (b) {
          resolve(new File([b], "residence-card-composition.jpg", { type: "image/jpeg" }));
        } else {
          reject(new Error("Failed to create composed A4 image"));
        }
      },
      "image/jpeg",
      0.92
    );
  });
}

export interface ResidenceCardUploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (
    cardType:
      | "alien_registration_card_blue"
      | "overseas_korean_resident_card_yellow"
      | "permanent_resident_card_green",
    frontFile: File | null,
    backFile: File | null,
    performOcr: boolean,
    reviewedFields?: OcrReviewFields | null,
    saveMeta?: ResidenceCardSaveMeta | null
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

interface CardPageMeta {
  pageIndex: number;
  side: DetectedCardSide;
  cardType: DetectedCardType;
  sideUnknown?: boolean;
}

interface CardSlot {
  slotKey: string;
  fileItemId: string;
  fileName: string;
  pageIndex: number;
  isPdfPage: boolean;
  pageCount: number;
  side: DetectedCardSide;
  cardType: DetectedCardType;
  dataUrl: string;
  rotation: number;
}

interface UploadedCardFileItem {
  id: string;
  file: File;
  isPdf: boolean;
  pageCount: number;
  pagePreviews: string[];
  pageDataUrls: string[];
  pagesMeta: CardPageMeta[];
  detectedSide: DetectedCardSide;
  detectedCardType: DetectedCardType;
  rotation: number;
  activePreviewPage: number;
}

function summarizeItemFromPages(pagesMeta: CardPageMeta[]): {
  detectedSide: DetectedCardSide;
  detectedCardType: DetectedCardType;
} {
  const hasFront = pagesMeta.some((p) => p.side === "앞면" || p.side === "앞뒤 모두");
  const hasBack = pagesMeta.some((p) => p.side === "뒷면" || p.side === "앞뒤 모두");
  let detectedSide: DetectedCardSide = "앞면";
  if (hasFront && hasBack) detectedSide = "앞뒤 모두";
  else if (hasBack) detectedSide = "뒷면";
  else detectedSide = "앞면";

  const known = pagesMeta.find((p) => p.cardType && p.cardType !== "알 수 없음")?.cardType;
  return {
    detectedSide,
    detectedCardType: known || "알 수 없음",
  };
}

async function composeA4FromSlots(frontSlot: CardSlot, backSlot: CardSlot): Promise<File> {
  const [frontRotatedUrl, backRotatedUrl] = await Promise.all([
    rotateDataUrl(frontSlot.dataUrl, frontSlot.rotation),
    rotateDataUrl(backSlot.dataUrl, backSlot.rotation),
  ]);
  const [frontRawBlob, backRawBlob] = await Promise.all([
    dataUrlToBlob(frontRotatedUrl),
    dataUrlToBlob(backRotatedUrl),
  ]);
  const [frontCropped, backCropped] = await Promise.all([
    safeCropCardForA4(frontRawBlob, false),
    safeCropCardForA4(backRawBlob, true),
  ]);
  return await composeA4(frontCropped, backCropped);
}

const EMPTY_REVIEW_FIELDS: OcrReviewFields = {
  customerName: "",
  customerNameKor: "",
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
};

async function compressDataUrl(
  dataUrl: string,
  maxLongEdge = 1800,
  quality = 0.85
): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const longEdge = Math.max(img.width, img.height);
      const scale = longEdge > maxLongEdge ? maxLongEdge / longEdge : 1;
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) return resolve(dataUrl);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      resolve(canvas.toDataURL("image/jpeg", quality));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

async function rotateDataUrl(dataUrl: string, degrees: number): Promise<string> {
  const norm = ((degrees % 360) + 360) % 360;
  if (norm === 0) return dataUrl;
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      if (norm === 90 || norm === 270) {
        canvas.width = img.height;
        canvas.height = img.width;
      } else {
        canvas.width = img.width;
        canvas.height = img.height;
      }
      const ctx = canvas.getContext("2d");
      if (!ctx) return resolve(dataUrl);
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate((norm * Math.PI) / 180);
      ctx.drawImage(img, -img.width / 2, -img.height / 2);
      resolve(canvas.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

async function prepareUploadedFile(file: File): Promise<UploadedCardFileItem> {
  const id = `file_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const isPdf =
    file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");

  if (isPdf) {
    const arrayBuffer = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    const totalPages = pdf.numPages;
    const pageDataUrls: string[] = [];

    for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const baseViewport = page.getViewport({ scale: 1.0 });
      const maxDim = Math.max(baseViewport.width, baseViewport.height);
      const scale = Math.min(2.2, Math.max(1.2, 1800 / maxDim));
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("PDF 렌더링 캔버스를 초기화하지 못했습니다.");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport } as any).promise;
      pageDataUrls.push(canvas.toDataURL("image/jpeg", 0.86));
    }

    const pagesMeta: CardPageMeta[] = Array.from({ length: totalPages }, (_, pageIndex) => ({
      pageIndex,
      side: totalPages === 2 ? (pageIndex === 0 ? "앞면" : "뒷면") : totalPages > 2 ? "앞뒤 모두" : "앞면",
      cardType: "알 수 없음",
    }));

    return {
      id,
      file,
      isPdf: true,
      pageCount: totalPages,
      pagePreviews: pageDataUrls,
      pageDataUrls,
      pagesMeta,
      detectedSide: totalPages > 1 ? "앞뒤 모두" : "앞면",
      detectedCardType: "알 수 없음",
      rotation: 0,
      activePreviewPage: 0,
    };
  }

  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("이미지 파일을 읽지 못했습니다."));
    reader.readAsDataURL(file);
  });
  const optimized = await compressDataUrl(rawDataUrl, 1800, 0.86);

  return {
    id,
    file,
    isPdf: false,
    pageCount: 1,
    pagePreviews: [optimized],
    pageDataUrls: [optimized],
    pagesMeta: [{ pageIndex: 0, side: "앞면", cardType: "알 수 없음" }],
    detectedSide: "앞면",
    detectedCardType: "알 수 없음",
    rotation: 0,
    activePreviewPage: 0,
  };
}

function deriveRegConsistency(regNum: string, birthDate: string, gender: string): {
  regWarning?: string;
  birthWarning?: string;
  genderWarning?: string;
} {
  const digits = regNum.replace(/\D/g, "");
  if (!digits) return {};
  if (digits.length !== 13) {
    return { regWarning: "등록번호는 13자리(YYMMDD-XXXXXXX)여야 합니다." };
  }
  const yy = parseInt(digits.slice(0, 2), 10);
  const mm = parseInt(digits.slice(2, 4), 10);
  const dd = parseInt(digits.slice(4, 6), 10);
  const g = parseInt(digits[6], 10);

  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) {
    return {
      regWarning: "등록번호 앞 6자리의 월/일이 올바르지 않습니다.",
      birthWarning: "생년월일을 확인해 주세요.",
    };
  }

  let century = 1900;
  if (g === 3 || g === 4 || g === 7 || g === 8) century = 2000;
  else if (g === 9 || g === 0) century = 1800;

  const expectedBirth = `${century + yy}${String(mm).padStart(2, "0")}${String(dd).padStart(2, "0")}`;
  const expectedGender = g % 2 === 1 ? "남성" : "여성";

  const result: { regWarning?: string; birthWarning?: string; genderWarning?: string } = {};
  const actualBirth = birthDate.replace(/\D/g, "");
  if (actualBirth && actualBirth !== expectedBirth) {
    result.regWarning = "등록번호와 생년월일이 일치하지 않습니다.";
    result.birthWarning = "등록번호 기준 생년월일과 다릅니다. 확인해 주세요.";
  }

  const normGender =
    gender === "M" || gender === "남" || gender === "남성" || gender === "male"
      ? "남성"
      : gender === "F" || gender === "여" || gender === "여성" || gender === "female"
        ? "여성"
        : "";
  if (normGender && normGender !== expectedGender) {
    result.regWarning = result.regWarning || "등록번호와 성별이 일치하지 않습니다.";
    result.genderWarning = "등록번호 성별 자리와 다릅니다. 확인해 주세요.";
  }

  return result;
}

const CARD_TYPE_OPTIONS: DetectedCardType[] = [
  "외국인등록증",
  "국내거소신고증",
  "영주증",
  "알 수 없음",
];

const CARD_SIDE_OPTIONS: DetectedCardSide[] = ["앞면", "뒷면", "앞뒤 모두"];

export function ResidenceCardUploadModal({
  isOpen,
  onClose,
  onSave,
  setFrontStatus,
  setBackStatus,
}: ResidenceCardUploadModalProps) {
  const { nationalities } = useData();
  const [step, setStep] = useState<"selection" | "review">("selection");
  const [uploadedItems, setUploadedItems] = useState<UploadedCardFileItem[]>([]);
  const [detectedCardType, setDetectedCardType] = useState<DetectedCardType>("외국인등록증");
  const [reviewedFields, setReviewedFields] = useState<OcrReviewFields>({ ...EMPTY_REVIEW_FIELDS });
  const [userEditedKeys, setUserEditedKeys] = useState<Record<string, boolean>>({});
  const [uncertainFields, setUncertainFields] = useState<string[]>([]);
  const [consistencyWarnings, setConsistencyWarnings] = useState<string[]>([]);
  const [personMismatch, setPersonMismatch] = useState(false);
  const [personMismatchReason, setPersonMismatchReason] = useState("");
  const [usedHigherModel, setUsedHigherModel] = useState(false);
  const [ocrFailed, setOcrFailed] = useState(false);

  const [viewerImages, setViewerImages] = useState<OcrViewerImage[]>([]);
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [fieldLocations, setFieldLocations] = useState<Record<string, OcrFieldLocation>>({});
  const [activeFieldKey, setActiveFieldKey] = useState<string | null>(null);
  const [hoveredFieldKey, setHoveredFieldKey] = useState<string | null>(null);

  const [isPreparingFiles, setIsPreparingFiles] = useState(false);
  const [isRecognizing, setIsRecognizing] = useState(false);
  const [ocrProgressVal, setOcrProgressVal] = useState(0);
  const [ocrStepText, setOcrStepText] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [zoomedImage, setZoomedImage] = useState<{ url: string; rotation: number } | null>(null);
  const [mergedFile, setMergedFile] = useState<File | null>(null);
  const [mergedPreviewUrl, setMergedPreviewUrl] = useState<string | null>(null);
  const [isComposingA4, setIsComposingA4] = useState(false);
  const [composeError, setComposeError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const replaceInputRef = useRef<HTMLInputElement | null>(null);
  const replaceTargetIdRef = useRef<string | null>(null);
  const ocrAbortRef = useRef<AbortController | null>(null);
  const requestSeqRef = useRef<number>(0);
  const userEditedKeysRef = useRef<Record<string, boolean>>({});
  const isOpenRef = useRef<boolean>(isOpen);
  isOpenRef.current = isOpen;

  const cancelOngoingRecognition = () => {
    requestSeqRef.current += 1;
    if (ocrAbortRef.current) {
      ocrAbortRef.current.abort();
      ocrAbortRef.current = null;
    }
  };

  useEffect(() => {
    if (!isOpen) {
      cancelOngoingRecognition();
      setIsRecognizing(false);
      return;
    }
    cancelOngoingRecognition();
    setStep("selection");
    setUploadedItems([]);
    setDetectedCardType("외국인등록증");
    setReviewedFields({ ...EMPTY_REVIEW_FIELDS });
    setUserEditedKeys({});
    userEditedKeysRef.current = {};
    setUncertainFields([]);
    setConsistencyWarnings([]);
    setPersonMismatch(false);
    setPersonMismatchReason("");
    setUsedHigherModel(false);
    setOcrFailed(false);
    setViewerImages([]);
    setActiveImageIndex(0);
    setFieldLocations({});
    setActiveFieldKey(null);
    setHoveredFieldKey(null);
    setErrorMessage(null);
    setOcrProgressVal(0);
    setOcrStepText("");
    setZoomedImage(null);
    setMergedFile(null);
    setMergedPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setIsComposingA4(false);
    setComposeError(null);

    return () => {
      cancelOngoingRecognition();
    };
  }, [isOpen]);

  const mapNationalityToAdminValue = (rawNat: string): string => {
    const trimmed = (rawNat || "").trim();
    if (!trimmed) return "";
    if (!Array.isArray(nationalities) || nationalities.length === 0) return trimmed;

    const exact = nationalities.find(
      (n) =>
        n.name === trimmed ||
        n.mrzCode?.toUpperCase() === trimmed.toUpperCase() ||
        (n.englishName && isNationalityMatch(trimmed, n.englishName))
    );
    if (exact) return exact.name;

    const upper = trimmed.toUpperCase();
    const partial = nationalities.find(
      (n) =>
        (n.englishName && n.englishName.toUpperCase().includes(upper)) ||
        (n.name && trimmed.includes(n.name))
    );
    return partial ? partial.name : trimmed;
  };

  const runAutoCardRecognition = async (itemsToAnalyze: UploadedCardFileItem[]) => {
    if (itemsToAnalyze.length === 0) return;

    // Cancel any previous in-flight recognition to prevent duplicate/stale calls
    cancelOngoingRecognition();
    const mySeq = requestSeqRef.current;
    const controller = new AbortController();
    ocrAbortRef.current = controller;

    setStep("review");
    setIsRecognizing(true);
    setOcrFailed(false);
    setErrorMessage(null);
    setOcrProgressVal(12);
    setOcrStepText("신분증 종류와 앞/뒷면을 자동으로 판별하는 중...");

    let progressTimer: number | null = window.setInterval(() => {
      setOcrProgressVal((prev) => (prev < 86 ? prev + 6 : prev));
    }, 650);

    let timedOut = false;
    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, 55000);

    try {
      const apiItems: Array<{ id: string; dataUrl: string; label: string; fileItemId: string }> = [];
      for (const item of itemsToAnalyze) {
        for (let pIdx = 0; pIdx < item.pageDataUrls.length; pIdx++) {
          const rotated = await rotateDataUrl(item.pageDataUrls[pIdx], item.rotation);
          apiItems.push({
            id: `${item.id}__p${pIdx + 1}`,
            dataUrl: rotated,
            label: item.isPdf ? `${item.file.name} (${pIdx + 1}p)` : item.file.name,
            fileItemId: item.id,
          });
        }
      }

      if (mySeq !== requestSeqRef.current || !isOpenRef.current) return;

      // Keep viewer images strictly 1:1 with the exact images sent to AI
      setViewerImages(
        apiItems.map((it, idx) => ({
          id: it.id,
          url: it.dataUrl,
          label: apiItems.length > 1 ? `${idx + 1}페이지` : it.label,
          fileName: it.label,
        }))
      );
      setActiveImageIndex((prev) => Math.min(prev, Math.max(0, apiItems.length - 1)));
      setFieldLocations({});

      setOcrStepText("인식 중...");

      const res = await fetchOcrApi("/api/ocr", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "CARD",
          items: apiItems.map(({ id, dataUrl, label }) => ({ id, dataUrl, label })),
        }),
        signal: controller.signal,
      });

      window.clearTimeout(timeoutId);
      if (mySeq !== requestSeqRef.current || !isOpenRef.current) return;

      if (res.status === 401 || res.status === 403) {
        throw new Error(getOcrAuthErrorMessage(res.status));
      }

      const payload = await res.json().catch(() => null);
      if (!res.ok || !payload?.success) {
        throw new Error(payload?.message || payload?.error || `인식 실패 (${res.status})`);
      }

      const result = payload.data || {};
      const pages: any[] = Array.isArray(result.pages) ? result.pages : [];

      // Map per-page detection back to each uploaded file and individual PDF pages
      const updatedItems = itemsToAnalyze.map((fileItem) => {
        const matchedPages = pages.filter((p) =>
          String(p.id || "").startsWith(`${fileItem.id}__p`)
        );
        if (matchedPages.length === 0) return fileItem;

        const nextPagesMeta: CardPageMeta[] = fileItem.pageDataUrls.map((_, pIdx) => {
          const matched = matchedPages.find(
            (p) => String(p.id || "") === `${fileItem.id}__p${pIdx + 1}`
          );
          const rawSide = matched?.side;
          const isKnownSide =
            rawSide === "앞면" || rawSide === "뒷면" || rawSide === "앞뒤 모두";
          const side: DetectedCardSide = isKnownSide
            ? rawSide
            : fileItem.pagesMeta[pIdx]?.side || "앞면";
          const rawType = matched?.cardType;
          const cardType: DetectedCardType =
            rawType === "외국인등록증" ||
            rawType === "국내거소신고증" ||
            rawType === "영주증" ||
            rawType === "알 수 없음"
              ? rawType
              : "알 수 없음";
          return { pageIndex: pIdx, side, cardType, sideUnknown: !isKnownSide };
        });

        const summary = summarizeItemFromPages(nextPagesMeta);

        return {
          ...fileItem,
          pagesMeta: nextPagesMeta,
          detectedSide: summary.detectedSide,
          detectedCardType: summary.detectedCardType,
        };
      });

      setUploadedItems(updatedItems);

      // Update viewer labels with detected sides so tabs clearly say "앞면" / "뒷면"
      const nextViewerLabels: OcrViewerImage[] = [];
      let flatIdx = 0;
      for (const fileItem of updatedItems) {
        for (let pIdx = 0; pIdx < fileItem.pageDataUrls.length; pIdx++) {
          const meta = fileItem.pagesMeta[pIdx];
          const apiItem = apiItems[flatIdx];
          if (apiItem) {
            const sideTag = meta?.sideUnknown ? "구분 미확인" : meta?.side || "";
            nextViewerLabels.push({
              id: apiItem.id,
              url: apiItem.dataUrl,
              label: fileItem.isPdf
                ? `${pIdx + 1}p (${sideTag})`
                : `${sideTag || apiItem.label}`,
              fileName: apiItem.label,
            });
          }
          flatIdx += 1;
        }
      }
      if (nextViewerLabels.length > 0) {
        setViewerImages(nextViewerLabels);
      }

      const nextCardType: DetectedCardType =
        (result.detectedCardType as DetectedCardType) ||
        updatedItems.find((i) => i.detectedCardType !== "알 수 없음")?.detectedCardType ||
        "알 수 없음";
      setDetectedCardType(nextCardType);

      const mismatch = Boolean(result.personMismatch);
      setPersonMismatch(mismatch);
      setPersonMismatchReason(result.personMismatchReason || "");
      setUsedHigherModel(Boolean(result.usedHigherModel));

      const normalizedStay = normalizeStringArray(result.stayPeriodTable);
      const normalizedAddr = normalizeStringArray(result.addressHistoryTable);
      const latestStayRow =
        normalizedStay.length > 0 ? normalizedStay[normalizedStay.length - 1] : "";
      const latestAddrRow =
        normalizedAddr.length > 0 ? normalizedAddr[normalizedAddr.length - 1] : "";

      let cleanRegNum = String(result.registrationNumber || "")
        .replace(/[^0-9-]/g, "")
        .trim();
      if (/^\d{13}$/.test(cleanRegNum)) {
        cleanRegNum = `${cleanRegNum.slice(0, 6)}-${cleanRegNum.slice(6)}`;
      }

      const cleanBirth = extractDateFromString(result.birthDate || "");
      const cleanIssue = extractDateFromString(result.issueDate || "");
      const cleanStayStart =
        extractDateFromString(result.stayStartDate || "") ||
        parseStayPeriodStart(latestStayRow);
      const cleanStayEnd =
        extractDateFromString(result.stayExpiryDate || result.stayEndDate || "") ||
        parseStayPeriodEnd(latestStayRow);
      const cleanAddr =
        String(result.customerAddress || "").trim() || extractAddressFromRow(latestAddrRow);

      let genderVal = String(result.gender || "").trim();
      if (genderVal === "M" || genderVal === "남" || genderVal === "male") genderVal = "남성";
      else if (genderVal === "F" || genderVal === "여" || genderVal === "female") genderVal = "여성";

      const keyMap: Record<string, string> = {
        fullName: "customerName",
        birthDate: "customerBirthDate",
        stayExpiryDate: "stayEndDate",
      };

      // Map fieldLocations to review input keys without guessing missing boxes
      const mappedLocations: Record<string, OcrFieldLocation> = {};
      if (result.fieldLocations && typeof result.fieldLocations === "object") {
        for (const [rawKey, rawLoc] of Object.entries(result.fieldLocations)) {
          if (!rawLoc || typeof rawLoc !== "object") continue;
          const loc = rawLoc as any;
          const normBox = normalizeBox2d(loc.box_2d);
          if (!normBox) continue;
          const targetKey = keyMap[rawKey] || rawKey;
          const imgIdx =
            typeof loc.imageIndex === "number" &&
            loc.imageIndex >= 0 &&
            loc.imageIndex < apiItems.length
              ? loc.imageIndex
              : 0;
          mappedLocations[targetKey] = {
            imageIndex: imgIdx,
            box_2d: normBox,
          };
        }
      }
      setFieldLocations(mismatch ? {} : mappedLocations);

      // Preserve any fields manually edited by staff when re-recognizing!
      const edited = userEditedKeysRef.current;
      if (mismatch) {
        setReviewedFields((prev) => ({
          customerName: edited.customerName ? prev.customerName : "",
          customerNameKor: edited.customerNameKor ? prev.customerNameKor : "",
          customerBirthDate: edited.customerBirthDate ? prev.customerBirthDate : "",
          nationality: edited.nationality ? prev.nationality : "",
          registrationNumber: edited.registrationNumber ? prev.registrationNumber : "",
          gender: edited.gender ? prev.gender : "",
          visaType: edited.visaType ? prev.visaType : "",
          issueDate: edited.issueDate ? prev.issueDate : "",
          stayStartDate: edited.stayStartDate ? prev.stayStartDate : "",
          stayEndDate: edited.stayEndDate ? prev.stayEndDate : "",
          customerAddress: edited.customerAddress ? prev.customerAddress : "",
          stayPeriodTable: edited.stayPeriodTable ? prev.stayPeriodTable : [],
          addressHistoryTable: edited.addressHistoryTable ? prev.addressHistoryTable : [],
        }));
      } else {
        const recognized: OcrReviewFields = {
          customerName: String(result.fullName || "").trim(),
          customerNameKor: String(result.fullNameKor || "").trim(),
          customerBirthDate: cleanBirth,
          nationality: mapNationalityToAdminValue(result.nationality || ""),
          registrationNumber: cleanRegNum,
          gender: genderVal,
          visaType: String(result.visaType || "").trim(),
          issueDate: cleanIssue,
          stayStartDate: cleanStayStart,
          stayEndDate: cleanStayEnd,
          customerAddress: cleanAddr,
          stayPeriodTable: normalizedStay,
          addressHistoryTable: normalizedAddr,
        };
        setReviewedFields((prev) => ({
          customerName: edited.customerName ? prev.customerName : recognized.customerName,
          customerNameKor: edited.customerNameKor ? prev.customerNameKor : recognized.customerNameKor,
          customerBirthDate: edited.customerBirthDate ? prev.customerBirthDate : recognized.customerBirthDate,
          nationality: edited.nationality ? prev.nationality : recognized.nationality,
          registrationNumber: edited.registrationNumber ? prev.registrationNumber : recognized.registrationNumber,
          gender: edited.gender ? prev.gender : recognized.gender,
          visaType: edited.visaType ? prev.visaType : recognized.visaType,
          issueDate: edited.issueDate ? prev.issueDate : recognized.issueDate,
          stayStartDate: edited.stayStartDate ? prev.stayStartDate : recognized.stayStartDate,
          stayEndDate: edited.stayEndDate ? prev.stayEndDate : recognized.stayEndDate,
          customerAddress: edited.customerAddress ? prev.customerAddress : recognized.customerAddress,
          stayPeriodTable: edited.stayPeriodTable ? prev.stayPeriodTable : recognized.stayPeriodTable,
          addressHistoryTable: edited.addressHistoryTable ? prev.addressHistoryTable : recognized.addressHistoryTable,
        }));
      }

      const mappedUncertain: string[] = Array.isArray(result.uncertainFields)
        ? result.uncertainFields.map((k: string) => keyMap[k] || k)
        : [];
      setUncertainFields(mappedUncertain);
      setConsistencyWarnings(
        Array.isArray(result.consistencyWarnings) ? result.consistencyWarnings : []
      );

      const anyFront = updatedItems.some(
        (i) => i.detectedSide === "앞면" || i.detectedSide === "앞뒤 모두"
      );
      const anyBack = updatedItems.some(
        (i) => i.detectedSide === "뒷면" || i.detectedSide === "앞뒤 모두"
      );
      if (anyFront) setFrontStatus("success");
      if (anyBack) setBackStatus("success");

      setOcrFailed(false);
      setOcrProgressVal(100);
      setStep("review");
    } catch (err: any) {
      window.clearTimeout(timeoutId);
      if (mySeq !== requestSeqRef.current || !isOpenRef.current) return;
      if (err?.name === "AbortError" && !timedOut) return;

      setOcrFailed(true);
      const msg =
        err?.name === "AbortError"
          ? "정밀 인식 응답 시간이 초과되었습니다. 원본을 직접 확인·입력하거나 다시 시도해 주세요."
          : err?.message || "인식 실패: 원본을 직접 확인·입력하거나 다시 시도해 주세요.";
      setErrorMessage(msg);
    } finally {
      if (progressTimer) window.clearInterval(progressTimer);
      if (mySeq === requestSeqRef.current) {
        ocrAbortRef.current = null;
        setIsRecognizing(false);
      }
    }
  };

  const handleAddFiles = async (fileList: FileList | File[], autoRecognize = true) => {
    const incoming = Array.from(fileList).filter((f) => {
      const lower = f.name.toLowerCase();
      return (
        f.type.startsWith("image/") ||
        f.type === "application/pdf" ||
        lower.endsWith(".pdf") ||
        lower.endsWith(".jpg") ||
        lower.endsWith(".jpeg") ||
        lower.endsWith(".png") ||
        lower.endsWith(".webp")
      );
    });
    if (incoming.length === 0) {
      setErrorMessage("JPG, PNG, WEBP 또는 PDF 파일만 업로드할 수 있습니다.");
      return;
    }

    const isFreshUpload = uploadedItems.length === 0;
    setIsPreparingFiles(true);
    setErrorMessage(null);
    try {
      const prepared: UploadedCardFileItem[] = [];
      for (const f of incoming) {
        prepared.push(await prepareUploadedFile(f));
      }
      if (isFreshUpload) {
        setUserEditedKeys({});
        userEditedKeysRef.current = {};
      }
      const nextItems = [...uploadedItems, ...prepared];
      setUploadedItems(nextItems);
      setStep("review");
      if (autoRecognize) {
        void runAutoCardRecognition(nextItems);
      }
    } catch (err: any) {
      setErrorMessage(err?.message || "파일을 불러오는 중 오류가 발생했습니다.");
    } finally {
      setIsPreparingFiles(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleReplaceFile = async (targetId: string, file: File) => {
    const lower = file.name.toLowerCase();
    const valid =
      file.type.startsWith("image/") ||
      file.type === "application/pdf" ||
      lower.endsWith(".pdf") ||
      lower.endsWith(".jpg") ||
      lower.endsWith(".jpeg") ||
      lower.endsWith(".png") ||
      lower.endsWith(".webp");
    if (!valid) {
      setErrorMessage("JPG, PNG, WEBP 또는 PDF 파일만 업로드할 수 있습니다.");
      return;
    }

    setIsPreparingFiles(true);
    setErrorMessage(null);
    try {
      const prepared = await prepareUploadedFile(file);
      const nextItems = uploadedItems.map((item) => (item.id === targetId ? prepared : item));
      setUploadedItems(nextItems);
      void runAutoCardRecognition(nextItems);
    } catch (err: any) {
      setErrorMessage(err?.message || "파일 교체 중 오류가 발생했습니다.");
    } finally {
      setIsPreparingFiles(false);
      replaceTargetIdRef.current = null;
      if (replaceInputRef.current) replaceInputRef.current.value = "";
    }
  };

  const handleRemoveFile = (id: string) => {
    const next = uploadedItems.filter((item) => item.id !== id);
    setUploadedItems(next);
    if (next.length === 0) {
      cancelOngoingRecognition();
      setIsRecognizing(false);
      setStep("selection");
      setPersonMismatch(false);
      setPersonMismatchReason("");
      setReviewedFields({ ...EMPTY_REVIEW_FIELDS });
      setUserEditedKeys({});
      userEditedKeysRef.current = {};
      setUncertainFields([]);
      setFieldLocations({});
      setViewerImages([]);
      setActiveFieldKey(null);
      setOcrFailed(false);
      setErrorMessage(null);
    } else {
      void runAutoCardRecognition(next);
    }
  };

  const handleUpdateFileSide = (id: string, side: DetectedCardSide) => {
    setUploadedItems((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const nextPagesMeta = item.pagesMeta.map((p) => ({ ...p, side, sideUnknown: false }));
        return {
          ...item,
          detectedSide: side,
          pagesMeta: nextPagesMeta,
        };
      })
    );
  };

  const handleUpdatePageSide = (id: string, pageIndex: number, side: DetectedCardSide) => {
    setUploadedItems((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const nextPagesMeta = item.pagesMeta.map((p) =>
          p.pageIndex === pageIndex ? { ...p, side, sideUnknown: false } : p
        );
        const summary = summarizeItemFromPages(nextPagesMeta);
        return {
          ...item,
          pagesMeta: nextPagesMeta,
          detectedSide: summary.detectedSide,
        };
      })
    );
  };

  const handleUpdateFileCardType = (id: string, cardType: DetectedCardType) => {
    setUploadedItems((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const nextPagesMeta = item.pagesMeta.map((p) => ({ ...p, cardType }));
        return {
          ...item,
          detectedCardType: cardType,
          pagesMeta: nextPagesMeta,
        };
      })
    );
    // Sync top-level default when there is no mismatch after update
    const remainingTypes = Array.from(
      new Set(
        uploadedItems
          .flatMap((it) =>
            it.id === id ? [cardType] : it.pagesMeta.map((p) => p.cardType)
          )
          .filter((t) => t !== "알 수 없음")
      )
    );
    if (remainingTypes.length === 1) {
      setDetectedCardType(remainingTypes[0]);
    } else if (remainingTypes.length === 0) {
      setDetectedCardType("알 수 없음");
    }
  };

  const handleUpdatePageCardType = (
    id: string,
    pageIndex: number,
    cardType: DetectedCardType
  ) => {
    setUploadedItems((prev) =>
      prev.map((item) => {
        if (item.id !== id) return item;
        const nextPagesMeta = item.pagesMeta.map((p) =>
          p.pageIndex === pageIndex ? { ...p, cardType } : p
        );
        const summary = summarizeItemFromPages(nextPagesMeta);
        return {
          ...item,
          pagesMeta: nextPagesMeta,
          detectedCardType: summary.detectedCardType,
        };
      })
    );
  };

  const handleApplyGlobalCardType = (cardType: DetectedCardType) => {
    setDetectedCardType(cardType);
    setUploadedItems((prev) =>
      prev.map((item) => ({
        ...item,
        detectedCardType: cardType,
        pagesMeta: item.pagesMeta.map((p) => ({ ...p, cardType })),
      }))
    );
  };

  const handleRotateFile = (id: string, delta: number) => {
    const nextItems = uploadedItems.map((item) =>
      item.id === id
        ? { ...item, rotation: (item.rotation + delta + 360) % 360 }
        : item
    );
    setUploadedItems(nextItems);
    void runAutoCardRecognition(nextItems);
  };

  const handleFieldChange = (key: keyof OcrReviewFields, value: string) => {
    setReviewedFields((prev) => ({ ...prev, [key]: value }));
    userEditedKeysRef.current = { ...userEditedKeysRef.current, [key]: true };
    setUserEditedKeys((prev) => ({ ...prev, [key]: true }));
  };

  const liveConsistency = useMemo(
    () =>
      deriveRegConsistency(
        reviewedFields.registrationNumber,
        reviewedFields.customerBirthDate,
        reviewedFields.gender
      ),
    [
      reviewedFields.registrationNumber,
      reviewedFields.customerBirthDate,
      reviewedFields.gender,
    ]
  );

  const getFieldWarning = (key: keyof OcrReviewFields): string | null => {
    if (key === "registrationNumber" && liveConsistency.regWarning) {
      return liveConsistency.regWarning;
    }
    if (key === "customerBirthDate" && liveConsistency.birthWarning) {
      return liveConsistency.birthWarning;
    }
    if (key === "gender" && liveConsistency.genderWarning) {
      return liveConsistency.genderWarning;
    }
    if (uncertainFields.includes(key) && !userEditedKeys[key]) {
      return "인식 결과를 다시 확인해 주세요.";
    }
    return null;
  };

  const isFieldHighlighted = (key: keyof OcrReviewFields): boolean => {
    return Boolean(getFieldWarning(key));
  };

  const mergeInfo = useMemo(() => {
    const slots: CardSlot[] = [];
    for (const item of uploadedItems) {
      for (let pIdx = 0; pIdx < item.pageDataUrls.length; pIdx++) {
        const meta = item.pagesMeta[pIdx] || {
          pageIndex: pIdx,
          side: item.detectedSide,
          cardType: item.detectedCardType,
        };
        slots.push({
          slotKey: `${item.id}__p${pIdx}`,
          fileItemId: item.id,
          fileName: item.file.name,
          pageIndex: pIdx,
          isPdfPage: item.isPdf,
          pageCount: item.pageCount,
          side: meta.side,
          cardType: meta.cardType,
          dataUrl: item.pageDataUrls[pIdx],
          rotation: item.rotation,
        });
      }
    }

    const frontSlots = slots.filter((s) => s.side === "앞면");
    const backSlots = slots.filter((s) => s.side === "뒷면");
    const bothSlots = slots.filter((s) => s.side === "앞뒤 모두");

    const knownCardTypes = Array.from(
      new Set(slots.map((s) => s.cardType).filter((t) => t !== "알 수 없음"))
    );
    const hasCardTypeConflict = knownCardTypes.length > 1;

    const hasDuplicateSideConflict =
      frontSlots.length > 1 ||
      backSlots.length > 1 ||
      (bothSlots.length > 0 && slots.length > 1);

    const conflictReasons: string[] = [];
    if (personMismatch) {
      conflictReasons.push(
        personMismatchReason || "서로 다른 사람의 신분증으로 판별되어 합치지 않았습니다."
      );
    }
    if (hasCardTypeConflict) {
      conflictReasons.push(
        `서로 다른 신분증 종류(${knownCardTypes.map(getCardBaseDocName).join(" / ")})가 포함되어 합치지 않았습니다. 종류를 같게 수정해 주세요.`
      );
    }
    if (hasDuplicateSideConflict) {
      if (frontSlots.length > 1) {
        conflictReasons.push(
          `앞면이 ${frontSlots.length}장 선택되어 합치지 않았습니다. 면 구분을 수정해 주세요.`
        );
      } else if (backSlots.length > 1) {
        conflictReasons.push(
          `뒷면이 ${backSlots.length}장 선택되어 합치지 않았습니다. 면 구분을 수정해 주세요.`
        );
      } else {
        conflictReasons.push(
          "'앞뒤 모두' 항목과 다른 파일/페이지가 함께 있어 합치지 않았습니다. 불필요한 파일을 삭제하거나 면 구분을 수정해 주세요."
        );
      }
    }

    const shouldMergeToA4 =
      conflictReasons.length === 0 &&
      bothSlots.length === 0 &&
      frontSlots.length === 1 &&
      backSlots.length === 1;

    const isSingleBothFile =
      conflictReasons.length === 0 &&
      bothSlots.length === 1 &&
      slots.length === 1 &&
      uploadedItems.length === 1;

    const effectiveCardType: DetectedCardType = hasCardTypeConflict
      ? "알 수 없음"
      : knownCardTypes.length === 1
        ? knownCardTypes[0]
        : detectedCardType;

    return {
      slots,
      frontSlot: frontSlots.length === 1 ? frontSlots[0] : null,
      backSlot: backSlots.length === 1 ? backSlots[0] : null,
      knownCardTypes,
      hasCardTypeConflict,
      hasDuplicateSideConflict,
      conflictReasons,
      shouldMergeToA4,
      isSingleBothFile,
      effectiveCardType,
    };
  }, [uploadedItems, personMismatch, personMismatchReason, detectedCardType]);

  // Automatically compose A4 preview (front on top, back on bottom) whenever valid front + back exist
  useEffect(() => {
    let cancelled = false;

    if (
      step !== "review" ||
      !mergeInfo.shouldMergeToA4 ||
      !mergeInfo.frontSlot ||
      !mergeInfo.backSlot
    ) {
      setMergedFile(null);
      setMergedPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
      setIsComposingA4(false);
      setComposeError(null);
      return;
    }

    const frontSlot = mergeInfo.frontSlot;
    const backSlot = mergeInfo.backSlot;

    setIsComposingA4(true);
    setComposeError(null);

    composeA4FromSlots(frontSlot, backSlot)
      .then((file) => {
        if (cancelled) return;
        const previewUrl = URL.createObjectURL(file);
        setMergedFile(file);
        setMergedPreviewUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return previewUrl;
        });
      })
      .catch(() => {
        if (cancelled) return;
        setMergedFile(null);
        setMergedPreviewUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return null;
        });
        setComposeError("A4 합본 미리보기를 만드는 중 오류가 발생했습니다.");
      })
      .finally(() => {
        if (!cancelled) setIsComposingA4(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    step,
    mergeInfo.shouldMergeToA4,
    mergeInfo.frontSlot?.slotKey,
    mergeInfo.frontSlot?.rotation,
    mergeInfo.frontSlot?.dataUrl,
    mergeInfo.backSlot?.slotKey,
    mergeInfo.backSlot?.rotation,
    mergeInfo.backSlot?.dataUrl,
  ]);

  // Cleanup object URL on unmount
  useEffect(() => {
    return () => {
      setMergedPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
    };
  }, []);

  const buildSaveMetaAsync = async (): Promise<ResidenceCardSaveMeta> => {
    if (mergeInfo.shouldMergeToA4 && mergeInfo.frontSlot && mergeInfo.backSlot) {
      const a4File =
        mergedFile || (await composeA4FromSlots(mergeInfo.frontSlot, mergeInfo.backSlot));
      const baseName = getCardBaseDocName(mergeInfo.effectiveCardType);
      return {
        detectedCardType: mergeInfo.effectiveCardType,
        saveFiles: [
          {
            file: a4File,
            docName: baseName,
            side: "both",
          },
        ],
        hasFront: true,
        hasBack: true,
      };
    }

    if (mergeInfo.isSingleBothFile && uploadedItems.length === 1) {
      const item = uploadedItems[0];
      const baseName = getCardBaseDocName(mergeInfo.effectiveCardType);
      let fileToSave = item.file;
      if (!item.isPdf && item.rotation !== 0 && item.pageDataUrls[0]) {
        const rotatedUrl = await rotateDataUrl(item.pageDataUrls[0], item.rotation);
        const rotatedBlob = await dataUrlToBlob(rotatedUrl);
        fileToSave = new File([rotatedBlob], item.file.name, {
          type: rotatedBlob.type || "image/jpeg",
        });
      }
      return {
        detectedCardType: mergeInfo.effectiveCardType,
        saveFiles: [
          {
            file: fileToSave,
            docName: baseName,
            side: "both",
          },
        ],
        hasFront: true,
        hasBack: true,
      };
    }

    // Unmerged save (single side OR unresolved non-person conflict)
    const saveFiles: ResidenceCardSaveFileItem[] = [];
    for (const item of uploadedItems) {
      let fileToSave = item.file;
      if (!item.isPdf && item.rotation !== 0 && item.pageDataUrls[0]) {
        const rotatedUrl = await rotateDataUrl(item.pageDataUrls[0], item.rotation);
        const rotatedBlob = await dataUrlToBlob(rotatedUrl);
        fileToSave = new File([rotatedBlob], item.file.name, {
          type: rotatedBlob.type || "image/jpeg",
        });
      }
      const itemType =
        item.detectedCardType !== "알 수 없음"
          ? item.detectedCardType
          : mergeInfo.effectiveCardType;
      saveFiles.push({
        file: fileToSave,
        docName: buildCardSaveDocName(itemType, item.detectedSide),
        side:
          item.detectedSide === "앞면"
            ? "front"
            : item.detectedSide === "뒷면"
              ? "back"
              : "both",
      });
    }

    return {
      detectedCardType: mergeInfo.effectiveCardType,
      saveFiles,
      hasFront: uploadedItems.some(
        (i) => i.detectedSide === "앞면" || i.detectedSide === "앞뒤 모두"
      ),
      hasBack: uploadedItems.some(
        (i) => i.detectedSide === "뒷면" || i.detectedSide === "앞뒤 모두"
      ),
    };
  };

  const buildNonEmptyReviewFields = (): Partial<OcrReviewFields> => {
    const out: Record<string, any> = {};
    const stringKeys: Array<keyof OcrReviewFields> = [
      "customerName",
      "customerNameKor",
      "customerBirthDate",
      "nationality",
      "registrationNumber",
      "gender",
      "visaType",
      "issueDate",
      "stayStartDate",
      "stayEndDate",
      "customerAddress",
    ];
    for (const k of stringKeys) {
      const val = String(reviewedFields[k] || "").trim();
      if (val) {
        out[k] = val;
      }
    }
    if (reviewedFields.stayPeriodTable && reviewedFields.stayPeriodTable.filter(Boolean).length > 0) {
      out.stayPeriodTable = reviewedFields.stayPeriodTable.filter(Boolean);
    }
    if (
      reviewedFields.addressHistoryTable &&
      reviewedFields.addressHistoryTable.filter(Boolean).length > 0
    ) {
      out.addressHistoryTable = reviewedFields.addressHistoryTable.filter(Boolean);
    }
    return out;
  };

  const handleSaveFilesOnly = async () => {
    if (isSubmitting || uploadedItems.length === 0) return;
    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      const meta = await buildSaveMetaAsync();
      const firstFront =
        meta.saveFiles.find((f) => f.side === "front" || f.side === "both")?.file ||
        meta.saveFiles[0]?.file ||
        null;
      const firstBack = meta.saveFiles.find((f) => f.side === "back")?.file || null;
      const ok = await onSave(
        mapDetectedCardTypeToLegacy(meta.detectedCardType),
        firstFront,
        firstBack,
        false,
        null,
        meta
      );
      if (ok) onClose();
    } catch (err: any) {
      setErrorMessage(err?.message || "파일 저장 중 오류가 발생했습니다.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReviewSave = async () => {
    if (isSubmitting || uploadedItems.length === 0 || personMismatch) return;
    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      const meta = await buildSaveMetaAsync();
      const filteredFields = buildNonEmptyReviewFields();
      const firstFront =
        meta.saveFiles.find((f) => f.side === "front" || f.side === "both")?.file ||
        meta.saveFiles[0]?.file ||
        null;
      const firstBack = meta.saveFiles.find((f) => f.side === "back")?.file || null;
      const hasFieldsToApply = Object.keys(filteredFields).length > 0;

      const ok = await onSave(
        mapDetectedCardTypeToLegacy(meta.detectedCardType),
        firstFront,
        firstBack,
        hasFieldsToApply,
        hasFieldsToApply ? (filteredFields as OcrReviewFields) : null,
        meta
      );
      if (ok) onClose();
    } catch (err: any) {
      setErrorMessage(err?.message || "저장 중 오류가 발생했습니다.");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  const CARD_REVIEW_FIELDS: Array<{ key: keyof OcrReviewFields; label: string }> = [
    { key: "customerName", label: "성명(영문)" },
    { key: "customerNameKor", label: "성명(한글)" },
    { key: "customerBirthDate", label: "생년월일" },
    { key: "nationality", label: "국적" },
    { key: "registrationNumber", label: "외국인등록번호" },
    { key: "gender", label: "성별" },
    { key: "visaType", label: "체류자격" },
    { key: "issueDate", label: "발급일자" },
    { key: "stayStartDate", label: "체류시작일" },
    { key: "stayEndDate", label: "체류만료일" },
    { key: "customerAddress", label: "체류지 주소" },
  ];

  const REQUIRED_CARD_KEYS: Array<keyof OcrReviewFields> = [
    "customerName",
    "customerBirthDate",
    "nationality",
    "registrationNumber",
    "gender",
    "visaType",
    "issueDate",
    "stayEndDate",
  ];
  const hasMissingRequired = REQUIRED_CARD_KEYS.some(
    (k) => !String(reviewedFields[k] || "").trim()
  );
  const hasRegConsistencyMismatch = Boolean(
    liveConsistency.regWarning || liveConsistency.birthWarning || liveConsistency.genderWarning
  );
  const hasUnknownSide = uploadedItems.some((item) =>
    item.pagesMeta.some((p) => p.sideUnknown)
  );
  const showReRecognizeButton =
    step === "review" &&
    (ocrFailed ||
      hasMissingRequired ||
      hasRegConsistencyMismatch ||
      uncertainFields.length > 0 ||
      mergeInfo.effectiveCardType === "알 수 없음" ||
      hasUnknownSide ||
      personMismatch);

  const highlightBoxes: OcrHighlightBox[] = Object.entries(fieldLocations).map(([key, loc]) => {
    const def = CARD_REVIEW_FIELDS.find((f) => f.key === key);
    const label =
      def?.label ||
      (key === "stayPeriodTable"
        ? "체류기간"
        : key === "addressHistoryTable"
          ? "체류지"
          : key);
    const rawVal = reviewedFields[key as keyof OcrReviewFields];
    const valuePreview = Array.isArray(rawVal) ? rawVal.join(" / ") : String(rawVal || "");
    return {
      fieldKey: key,
      label,
      valuePreview,
      imageIndex: loc.imageIndex,
      box_2d: loc.box_2d,
    };
  });

  const resolvedViewerImages: OcrViewerImage[] =
    viewerImages.length > 0
      ? viewerImages
      : uploadedItems.flatMap((item) =>
          item.pagePreviews.map((url, pIdx) => ({
            id: `${item.id}__p${pIdx + 1}`,
            url,
            label: item.isPdf ? `${pIdx + 1}p` : item.file.name,
            fileName: item.isPdf ? `${item.file.name} (${pIdx + 1}p)` : item.file.name,
          }))
        );

  return createPortal(
    <div
      className="fixed inset-0 z-[200] flex items-center justify-center p-2 sm:p-4 bg-black/60 backdrop-blur-sm"
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onMouseUp={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) {
          onClose();
        }
      }}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.95 }}
        onClick={(e) => e.stopPropagation()}
        className={`bg-white dark:bg-neutral-900 rounded-2xl shadow-2xl border border-neutral-200 dark:border-neutral-800 w-full overflow-hidden flex flex-col relative ${
          step === "review" ? "max-w-7xl h-[94vh] max-h-[960px]" : "max-w-3xl max-h-[90vh]"
        }`}
      >
        {/* Hidden Multi-file Input */}
        <input
          type="file"
          ref={fileInputRef}
          multiple
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              handleAddFiles(e.target.files, true);
            }
          }}
          accept="image/*,application/pdf"
          className="hidden"
        />

        {/* Hidden Single-file Replace Input */}
        <input
          type="file"
          ref={replaceInputRef}
          onChange={(e) => {
            const targetId = replaceTargetIdRef.current;
            const f = e.target.files?.[0];
            if (targetId && f) {
              handleReplaceFile(targetId, f);
            }
          }}
          accept="image/*,application/pdf"
          className="hidden"
        />

        {/* Preparing files overlay */}
        {isPreparingFiles && (
          <div className="absolute inset-0 bg-white/85 dark:bg-neutral-900/85 z-50 flex flex-col items-center justify-center p-6 space-y-3">
            <Loader2 className="w-10 h-10 text-amber-500 animate-spin" />
            <p className="text-sm font-semibold text-neutral-800 dark:text-neutral-200">
              파일 및 PDF 페이지를 준비하는 중...
            </p>
          </div>
        )}

        {/* Header */}
        <div className="px-5 py-4 border-b border-neutral-100 dark:border-neutral-800 flex justify-between items-center bg-neutral-50 dark:bg-neutral-900/50 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <h2 className="text-lg font-bold text-neutral-900 dark:text-neutral-100 truncate">
              {step === "review"
                ? `${getCardBaseDocName(mergeInfo.effectiveCardType)} · 정보 검토`
                : "신분증 인식 (등록증·거소증·영주증)"}
            </h2>
            {step === "review" && usedHigherModel && (
              <span className="px-2 py-0.5 text-[11px] font-semibold rounded bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border border-blue-200/70 dark:border-blue-800 shrink-0">
                정밀 인식
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {step === "review" && (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={isPreparingFiles}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-neutral-700 dark:text-neutral-300 bg-white dark:bg-neutral-800 border border-neutral-300 dark:border-neutral-700 rounded-xl hover:bg-neutral-50 dark:hover:bg-neutral-700/50 transition-all shadow-sm cursor-pointer disabled:opacity-50"
              >
                <Plus size={14} />
                <span>파일 추가</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="p-1.5 hover:bg-neutral-200 dark:hover:bg-neutral-700 rounded-lg text-neutral-500 dark:text-neutral-400 transition-colors disabled:opacity-40 cursor-pointer"
              aria-label="신분증 창 닫기"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Body */}
        {step === "selection" ? (
          <div className="p-6 overflow-y-auto flex-1 space-y-4">
            {errorMessage && (
              <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span className="font-medium leading-relaxed">{errorMessage}</span>
              </div>
            )}

            <div className="space-y-5">
              {/* Dropzone */}
              <div
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                    handleAddFiles(e.dataTransfer.files, true);
                  }
                }}
                className="border-2 border-dashed border-neutral-200 dark:border-neutral-700 hover:border-amber-500 hover:bg-amber-50/20 dark:hover:bg-amber-950/10 rounded-2xl p-10 flex flex-col items-center justify-center cursor-pointer transition-all text-center group"
              >
                <div className="p-4 bg-neutral-100 dark:bg-neutral-800 group-hover:bg-amber-100 dark:group-hover:bg-amber-950/50 rounded-2xl mb-3 transition-colors">
                  <Upload className="w-8 h-8 text-neutral-400 group-hover:text-amber-600 dark:group-hover:text-amber-400 transition-colors" />
                </div>
                <p className="text-sm font-bold text-neutral-800 dark:text-neutral-200">
                  신분증 파일 선택 또는 드래그 앤 드롭 (여러 장 가능)
                </p>
                <p className="text-xs text-neutral-400 dark:text-neutral-500 mt-2 max-w-md leading-relaxed">
                  외국인등록증 · 국내거소신고증 · 영주증 (JPG, PNG, WEBP, PDF 모든 페이지 지원)
                  <br />
                  <span className="text-amber-600 dark:text-amber-400 font-semibold">
                    파일을 올리면 종류·앞뒷면 판별과 인식을 바로 시작합니다.
                  </span>
                </p>
              </div>
            </div>
          </div>
        ) : (
          <OcrReviewSplitLayout
            images={resolvedViewerImages}
            activeImageIndex={activeImageIndex}
            onActiveImageIndexChange={setActiveImageIndex}
            boxes={highlightBoxes}
            activeFieldKey={activeFieldKey}
            hoveredFieldKey={hoveredFieldKey}
            onSelectField={(fieldKey) => setActiveFieldKey(fieldKey)}
            onHoverField={setHoveredFieldKey}
            isRecognizing={isRecognizing}
            recognizingTitle={ocrStepText || "인식 중..."}
            recognizingMessage="인식 중에도 하단 [파일만 저장]으로 바로 저장할 수 있습니다."
            recognizingProgress={ocrProgressVal}
            errorOverlay={
              ocrFailed && errorMessage
                ? {
                    title: "인식 실패",
                    message: errorMessage.includes("직접")
                      ? errorMessage
                      : `${errorMessage} 원본을 직접 확인·입력하거나 재인식해 주세요.`,
                    onRetry: () => void runAutoCardRecognition(uploadedItems),
                    retryLabel: "재인식",
                  }
                : null
            }
            rightPaneHeader={
              <div className="space-y-3">
                {errorMessage && !ocrFailed && (
                  <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span className="font-medium leading-relaxed">{errorMessage}</span>
                  </div>
                )}

                {/* Person mismatch warning */}
                {personMismatch && (
                  <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-200 flex items-start gap-2.5">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                    <div className="space-y-1 text-xs leading-relaxed">
                      <p className="font-bold">다른 사람의 신분증이 함께 업로드되었습니다</p>
                      <p>{personMismatchReason}</p>
                      <p className="text-rose-600 dark:text-rose-300">
                        잘못된 파일을 삭제하거나 교체하면 자동으로 다시 인식합니다.
                      </p>
                    </div>
                  </div>
                )}

                {/* Merge Conflict Warning */}
                {!personMismatch && (mergeInfo.hasCardTypeConflict || mergeInfo.hasDuplicateSideConflict) && (
                  <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                    <div className="space-y-1 text-xs leading-relaxed">
                      <p className="font-bold">A4 합본으로 합치지 않았습니다</p>
                      {mergeInfo.conflictReasons.map((reason, idx) => (
                        <p key={idx} className="text-[11px]">• {reason}</p>
                      ))}
                    </div>
                  </div>
                )}

                {/* Consistency Warnings Banner */}
                {(consistencyWarnings.length > 0 || uncertainFields.length > 0) && !personMismatch && (
                  <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                    <div className="space-y-0.5">
                      <p className="font-semibold">노란색으로 표시된 항목은 직원 확인이 필요합니다.</p>
                      {consistencyWarnings.map((w, idx) => (
                        <p key={idx} className="text-[11px]">• {w}</p>
                      ))}
                    </div>
                  </div>
                )}

                {/* Detected Card Type Override Bar */}
                <div className="p-3 rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-neutral-700 dark:text-neutral-200">
                      자동 구분된 신분증 종류
                      {mergeInfo.hasCardTypeConflict && (
                        <span className="ml-2 text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                          (파일 간 종류 불일치)
                        </span>
                      )}
                    </span>
                    <span className="text-[11px] text-neutral-400">파일명 자동 반영</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {CARD_TYPE_OPTIONS.map((opt) => (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => handleApplyGlobalCardType(opt)}
                        className={`px-2.5 py-1 text-xs font-bold rounded-lg border transition-colors cursor-pointer ${
                          !mergeInfo.hasCardTypeConflict && mergeInfo.effectiveCardType === opt
                            ? "bg-blue-600 text-white border-blue-600 shadow-xs"
                            : "bg-neutral-50 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 border-neutral-200 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-700"
                        }`}
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Merged A4 Preview Card */}
                {mergeInfo.shouldMergeToA4 && (
                  <div className="border border-blue-200 dark:border-blue-800 rounded-xl p-3 bg-blue-50/40 dark:bg-blue-950/20 flex items-center justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <span className="text-xs font-bold text-blue-800 dark:text-blue-300 inline-flex items-center gap-1.5">
                        <Layers className="w-3.5 h-3.5 shrink-0" />
                        A4 합본 미리보기 (위: 앞면 · 아래: 뒷면)
                      </span>
                      <p className="text-[11px] text-blue-700 dark:text-blue-400 truncate font-semibold">
                        파일 1개 저장: {getCardBaseDocName(mergeInfo.effectiveCardType)}.jpg
                      </p>
                      {composeError && (
                        <p className="text-[11px] text-rose-500">{composeError}</p>
                      )}
                    </div>
                    <div className="w-16 h-20 bg-white dark:bg-neutral-900 rounded border border-blue-200/70 dark:border-blue-900 overflow-hidden flex items-center justify-center shrink-0">
                      {isComposingA4 ? (
                        <Loader2 className="w-4 h-4 text-blue-600 animate-spin" />
                      ) : mergedPreviewUrl ? (
                        <img
                          referrerPolicy="no-referrer"
                          src={mergedPreviewUrl}
                          alt="A4 합본 미리보기"
                          className="w-full h-full object-contain cursor-pointer"
                          onClick={() => setZoomedImage({ url: mergedPreviewUrl, rotation: 0 })}
                        />
                      ) : null}
                    </div>
                  </div>
                )}

                {/* Uploaded files management list (replace, rotate, delete, side/type override) */}
                <details className="border border-neutral-200 dark:border-neutral-800 rounded-2xl bg-white dark:bg-neutral-900" open={mergeInfo.hasCardTypeConflict || mergeInfo.hasDuplicateSideConflict || hasUnknownSide || personMismatch}>
                  <summary className="px-3.5 py-2.5 text-xs font-bold text-neutral-700 dark:text-neutral-200 cursor-pointer flex items-center justify-between select-none">
                    <span>업로드 파일 관리 ({uploadedItems.length}개) · 교체 / 회전 / 면 구분</span>
                    <span className="text-[11px] font-normal text-neutral-400">펼쳐서 수정</span>
                  </summary>
                  <div className="px-3 pb-3 space-y-2.5 border-t border-neutral-100 dark:border-neutral-800 pt-2.5">
                    {uploadedItems.map((item) => {
                      const ext = getFileExtension(item.file.name);
                      const itemCardType =
                        item.detectedCardType !== "알 수 없음"
                          ? item.detectedCardType
                          : mergeInfo.effectiveCardType;
                      const saveDocName = buildCardSaveDocName(itemCardType, item.detectedSide);
                      const activePageMeta =
                        item.pagesMeta[item.activePreviewPage] || item.pagesMeta[0];

                      return (
                        <div
                          key={item.id}
                          className="border border-neutral-200 dark:border-neutral-800 rounded-xl p-2.5 bg-neutral-50/60 dark:bg-neutral-800/30 space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span
                              className="text-xs font-semibold text-neutral-700 dark:text-neutral-200 truncate"
                              title={item.file.name}
                            >
                              {item.file.name}
                            </span>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  replaceTargetIdRef.current = item.id;
                                  replaceInputRef.current?.click();
                                }}
                                className="px-2 py-1 text-[11px] font-semibold text-neutral-700 dark:text-neutral-200 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded hover:bg-neutral-100 dark:hover:bg-neutral-700 inline-flex items-center gap-1 cursor-pointer"
                                title="파일 교체 (교체 후 자동 재인식)"
                              >
                                <RefreshCw className="w-3 h-3" />
                                교체
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRotateFile(item.id, -90)}
                                className="p-1 text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded cursor-pointer"
                                title="반시계 90° 회전 (회전 후 자동 재인식)"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRotateFile(item.id, 90)}
                                className="p-1 text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded cursor-pointer"
                                title="시계 90° 회전 (회전 후 자동 재인식)"
                              >
                                <RotateCw className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRemoveFile(item.id)}
                                className="p-1 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded cursor-pointer"
                                title="파일 삭제"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>

                          {item.isPdf && item.pageCount > 1 && (
                            <div className="flex items-center justify-between text-[11px] text-neutral-500">
                              <span>PDF {item.pageCount}페이지 ({item.activePreviewPage + 1}p)</span>
                              <div className="flex items-center gap-1">
                                {Array.from({ length: item.pageCount }, (_, pIdx) => (
                                  <button
                                    key={pIdx}
                                    type="button"
                                    onClick={() =>
                                      setUploadedItems((prev) =>
                                        prev.map((x) =>
                                          x.id === item.id
                                            ? { ...x, activePreviewPage: pIdx }
                                            : x
                                        )
                                      )
                                    }
                                    className={`px-1.5 py-0.5 rounded font-semibold cursor-pointer ${
                                      item.activePreviewPage === pIdx
                                        ? "bg-blue-600 text-white"
                                        : "bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300"
                                    }`}
                                  >
                                    {pIdx + 1}p
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            <div className="grid grid-cols-3 gap-1">
                              {CARD_SIDE_OPTIONS.map((sideOpt) => {
                                const currentSide =
                                  item.isPdf && item.pageCount > 1
                                    ? activePageMeta?.side
                                    : item.detectedSide;
                                return (
                                  <button
                                    key={sideOpt}
                                    type="button"
                                    onClick={() =>
                                      item.isPdf && item.pageCount > 1
                                        ? handleUpdatePageSide(
                                            item.id,
                                            item.activePreviewPage,
                                            sideOpt
                                          )
                                        : handleUpdateFileSide(item.id, sideOpt)
                                    }
                                    className={`py-1 text-[11px] font-bold rounded-lg border transition-colors cursor-pointer ${
                                      currentSide === sideOpt
                                        ? "bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-900 border-neutral-900 dark:border-neutral-100"
                                        : "bg-white dark:bg-neutral-900 text-neutral-600 dark:text-neutral-300 border-neutral-200 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                                    }`}
                                  >
                                    {sideOpt}
                                  </button>
                                );
                              })}
                            </div>

                            <div className="grid grid-cols-4 gap-1">
                              {CARD_TYPE_OPTIONS.map((typeOpt) => {
                                const currentType =
                                  item.isPdf && item.pageCount > 1
                                    ? activePageMeta?.cardType
                                    : item.detectedCardType;
                                return (
                                  <button
                                    key={typeOpt}
                                    type="button"
                                    onClick={() =>
                                      item.isPdf && item.pageCount > 1
                                        ? handleUpdatePageCardType(
                                            item.id,
                                            item.activePreviewPage,
                                            typeOpt
                                          )
                                        : handleUpdateFileCardType(item.id, typeOpt)
                                    }
                                    className={`py-1 text-[10px] font-semibold rounded-lg border transition-colors cursor-pointer ${
                                      currentType === typeOpt
                                        ? "bg-blue-600 text-white border-blue-600"
                                        : "bg-white dark:bg-neutral-900 text-neutral-600 dark:text-neutral-300 border-neutral-200 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800"
                                    }`}
                                  >
                                    {typeOpt === "국내거소신고증"
                                      ? "거소증"
                                      : typeOpt === "외국인등록증"
                                        ? "등록증"
                                        : typeOpt === "알 수 없음"
                                          ? "미상"
                                          : typeOpt}
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          <div className="flex items-center justify-between gap-2 text-[11px] pt-1 border-t border-neutral-200/60 dark:border-neutral-700/60">
                            {mergeInfo.shouldMergeToA4 ? (
                              <>
                                <span className="text-neutral-500">합본 반영</span>
                                <span className="font-bold text-blue-700 dark:text-blue-400">
                                  {item.isPdf && item.pageCount > 1
                                    ? item.pagesMeta
                                        .map((p) =>
                                          p.side === "앞면"
                                            ? `${p.pageIndex + 1}p 위(앞면)`
                                            : p.side === "뒷면"
                                              ? `${p.pageIndex + 1}p 아래(뒷면)`
                                              : `${p.pageIndex + 1}p`
                                        )
                                        .join(" · ")
                                    : item.detectedSide === "앞면"
                                      ? "위(앞면)"
                                      : "아래(뒷면)"}
                                </span>
                              </>
                            ) : (
                              <>
                                <span className="text-neutral-500">저장 파일명</span>
                                <span className="font-bold text-blue-700 dark:text-blue-400 truncate">
                                  {saveDocName}{ext}
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </details>

                <div className="flex items-center justify-between pt-1">
                  <h3 className="text-xs font-bold text-neutral-500 dark:text-neutral-400 uppercase tracking-wider">
                    인식 정보 입력 및 검토
                  </h3>
                  <span className="text-[11px] text-neutral-400">
                    빈 항목은 기존 저장 값을 덮어쓰지 않습니다
                  </span>
                </div>
              </div>
            }
          >
            {/* All 11 existing inputs */}
            <div className="space-y-2.5">
              {CARD_REVIEW_FIELDS.map((field) => {
                const value = (reviewedFields[field.key] as string) || "";
                const warning = getFieldWarning(field.key);
                const highlighted = isFieldHighlighted(field.key);
                const isActive = activeFieldKey === field.key || hoveredFieldKey === field.key;
                const hasLoc = Boolean(fieldLocations[field.key]);

                return (
                  <div
                    key={field.key}
                    id={`ocr-field-row-${field.key}`}
                    onMouseEnter={() => setHoveredFieldKey(field.key)}
                    onMouseLeave={() => setHoveredFieldKey(null)}
                    onClick={() => setActiveFieldKey(field.key)}
                    className={`p-3 rounded-2xl border transition-all bg-white dark:bg-neutral-900 shadow-sm space-y-1.5 ${
                      isActive
                        ? "border-amber-400 ring-2 ring-amber-400/25 bg-amber-50/15"
                        : highlighted
                          ? "border-amber-300 dark:border-amber-700/70 bg-amber-50/40 dark:bg-amber-950/20"
                          : "border-neutral-200 dark:border-neutral-800"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-bold text-neutral-700 dark:text-neutral-200">
                        {field.label}
                      </label>
                      {!hasLoc && <NoLocationBadge />}
                    </div>
                    <input
                      type="text"
                      value={value}
                      onFocus={() => setActiveFieldKey(field.key)}
                      onChange={(e) => handleFieldChange(field.key, e.target.value)}
                      className={`w-full px-3 py-1.5 text-sm border rounded-lg outline-none transition ${
                        highlighted
                          ? "bg-amber-50/70 dark:bg-amber-950/30 border-amber-400 focus:border-amber-500 focus:ring-1 focus:ring-amber-400"
                          : "bg-white dark:bg-neutral-900 border-neutral-300 dark:border-neutral-700 focus:border-amber-500 focus:ring-1 focus:ring-amber-400"
                      }`}
                    />
                    {warning && (
                      <div className="text-[11px] text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>{warning}</span>
                      </div>
                    )}
                  </div>
                );
              })}

              {/* stayPeriodTable textarea */}
              <div
                id="ocr-field-row-stayPeriodTable"
                onMouseEnter={() => setHoveredFieldKey("stayPeriodTable")}
                onMouseLeave={() => setHoveredFieldKey(null)}
                onClick={() => setActiveFieldKey("stayPeriodTable")}
                className={`p-3 rounded-2xl border transition-all bg-white dark:bg-neutral-900 shadow-sm space-y-1.5 ${
                  activeFieldKey === "stayPeriodTable" || hoveredFieldKey === "stayPeriodTable"
                    ? "border-amber-400 ring-2 ring-amber-400/25 bg-amber-50/15"
                    : "border-neutral-200 dark:border-neutral-800"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-neutral-700 dark:text-neutral-200">
                    체류기간 (줄바꿈으로 구분)
                  </label>
                  {!fieldLocations.stayPeriodTable && <NoLocationBadge />}
                </div>
                <textarea
                  value={reviewedFields.stayPeriodTable?.join("\n") || ""}
                  onFocus={() => setActiveFieldKey("stayPeriodTable")}
                  onChange={(e) => {
                    setReviewedFields((prev) => ({
                      ...prev,
                      stayPeriodTable: e.target.value.split("\n"),
                    }));
                    userEditedKeysRef.current = {
                      ...userEditedKeysRef.current,
                      stayPeriodTable: true,
                    };
                    setUserEditedKeys((prev) => ({ ...prev, stayPeriodTable: true }));
                  }}
                  rows={3}
                  className="w-full px-3 py-1.5 text-sm bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 focus:border-amber-500 focus:ring-1 focus:ring-amber-400 rounded-lg outline-none transition resize-none"
                />
              </div>

              {/* addressHistoryTable textarea */}
              <div
                id="ocr-field-row-addressHistoryTable"
                onMouseEnter={() => setHoveredFieldKey("addressHistoryTable")}
                onMouseLeave={() => setHoveredFieldKey(null)}
                onClick={() => setActiveFieldKey("addressHistoryTable")}
                className={`p-3 rounded-2xl border transition-all bg-white dark:bg-neutral-900 shadow-sm space-y-1.5 ${
                  activeFieldKey === "addressHistoryTable" || hoveredFieldKey === "addressHistoryTable"
                    ? "border-amber-400 ring-2 ring-amber-400/25 bg-amber-50/15"
                    : "border-neutral-200 dark:border-neutral-800"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-bold text-neutral-700 dark:text-neutral-200">
                    체류지 (줄바꿈으로 구분)
                  </label>
                  {!fieldLocations.addressHistoryTable && <NoLocationBadge />}
                </div>
                <textarea
                  value={reviewedFields.addressHistoryTable?.join("\n") || ""}
                  onFocus={() => setActiveFieldKey("addressHistoryTable")}
                  onChange={(e) => {
                    setReviewedFields((prev) => ({
                      ...prev,
                      addressHistoryTable: e.target.value.split("\n"),
                    }));
                    userEditedKeysRef.current = {
                      ...userEditedKeysRef.current,
                      addressHistoryTable: true,
                    };
                    setUserEditedKeys((prev) => ({ ...prev, addressHistoryTable: true }));
                  }}
                  rows={3}
                  className="w-full px-3 py-1.5 text-sm bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 focus:border-amber-500 focus:ring-1 focus:ring-amber-400 rounded-lg outline-none transition resize-none"
                />
              </div>
            </div>
          </OcrReviewSplitLayout>
        )}

        {/* Unified Footer */}
        {step === "selection" ? (
          <OcrReviewFooter
            leftContent={
              <button
                type="button"
                onClick={handleSaveFilesOnly}
                disabled={uploadedItems.length === 0 || isSubmitting || isPreparingFiles}
                className="px-4 py-2 text-xs font-bold text-neutral-700 dark:text-neutral-200 bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 rounded-xl disabled:opacity-50 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Save size={14} />
                <span>파일만 저장</span>
              </button>
            }
            showReRecognize={false}
            onCancel={onClose}
            onSave={handleSaveFilesOnly}
            saveDisabled={uploadedItems.length === 0 || isSubmitting || isPreparingFiles}
            isSaving={isSubmitting}
          />
        ) : (
          <OcrReviewFooter
            leftContent={
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    cancelOngoingRecognition();
                    setIsRecognizing(false);
                    setStep("selection");
                  }}
                  disabled={isSubmitting}
                  className="px-3 py-2 text-xs font-bold text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-xl inline-flex items-center gap-1 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <ArrowLeft size={14} />
                  <span>이전</span>
                </button>
                <button
                  type="button"
                  onClick={handleSaveFilesOnly}
                  disabled={uploadedItems.length === 0 || isSubmitting || isPreparingFiles}
                  className="px-3.5 py-2 text-xs font-bold text-neutral-700 dark:text-neutral-200 bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 rounded-xl disabled:opacity-50 inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                  title="인식 완료 전에도 파일만 바로 저장할 수 있습니다"
                >
                  <Save size={14} />
                  <span>파일만 저장</span>
                </button>
              </div>
            }
            showReRecognize={showReRecognizeButton}
            onReRecognize={() => void runAutoCardRecognition(uploadedItems)}
            reRecognizeDisabled={uploadedItems.length === 0 || isSubmitting}
            isRecognizing={isRecognizing}
            onCancel={onClose}
            onSave={handleReviewSave}
            saveDisabled={
              uploadedItems.length === 0 ||
              isSubmitting ||
              isRecognizing ||
              isComposingA4 ||
              personMismatch
            }
            isSaving={isSubmitting}
          />
        )}

        {/* A4 Merged Preview Zoom Lightbox */}
        {zoomedImage && (
          <div
            className="fixed inset-0 z-[250] bg-black/85 flex items-center justify-center p-6"
            onClick={() => setZoomedImage(null)}
          >
            <button
              type="button"
              onClick={() => setZoomedImage(null)}
              className="absolute top-4 right-4 p-2 rounded-full bg-white/15 text-white hover:bg-white/25 cursor-pointer"
              aria-label="확대 닫기"
            >
              <X size={22} />
            </button>
            <img
              referrerPolicy="no-referrer"
              src={zoomedImage.url}
              alt="확대 미리보기"
              style={{ transform: `rotate(${zoomedImage.rotation}deg)` }}
              className="max-w-[90vw] max-h-[85vh] object-contain rounded-lg"
              onClick={(e) => e.stopPropagation()}
            />
          </div>
        )}
      </motion.div>
    </div>,
    document.body
  );
}
