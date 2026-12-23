import * as pdfjsLib from "pdfjs-dist";
// @ts-ignore
import pdfWorker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { parseTd3Mrz, ParsedMrz } from "../../utils/mrzParser";
import {
  createChnRecoveryCrops,
  cleanupChnRecoveryCrops,
  ChnRecoveryCropResult,
} from "./imagePreprocessing";
import { OcrSession, OcrProgressUpdate, OcrLayoutBox } from "./ocrWorkerService";
import { OcrStatus, PassportOcrData, OcrFieldLocation, normalizeBox2d } from "../../types/ocr";
import {
  extractPassportIssueDate,
  extractGlobalEnglishIssueDate,
  parseDateString,
  parseHybridMatch,
  isFutureDate,
} from "../../utils/passportIssueDateExtractor";
import { BUILD_INFO } from "../../utils/buildInfo";
import { fetchOcrApi, getOcrAuthErrorMessage, OcrApiAuthError } from "../../utils/ocrApiClient";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker;

type CandidateMatch = {
  raw: string;
  startIndex: number;
  endIndex: number;
  type: string;
  value: string;
};

export function extractStrictChnRecoveryCandidate(
  text: string,
  birthDateStr?: string,
  expiryDateStr?: string
): string | null {
  const matches: CandidateMatch[] = [];
  const lines = text.split(/\r?\n/);

  const regexC_generalized =
    /(?:^|[^0-9A-Za-z])([0-9OoilL]{1,2})[\s/|\\.-]+(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|SEPT|OCT|NOV|DEC)\.?[\s/|\\.-]+([0-9OoilL]{4})(?=$|[^0-9A-Za-z])/gi;
  const regexHybrid =
    /(?:^|[^0-9A-Za-z])([0-9OoilL]{1,2})[\s/|\\.-]+([0-9OoilL]{1,2}[A-Za-z]?)\s*[월月]?[\s/|\\.-]*(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|SEPT|OCT|NOV|DEC)\.?[\s/|\\.-]+([0-9OoilL]{4})(?=$|[^0-9A-Za-z])/gi;
  const regexA =
    /(?:^|[^0-9A-Za-z])([0-9OoilL]{4})[-./년年\s]+([0-9OoilL]{1,2})[-./월月\s]+([0-9OoilL]{1,2})(?:일日)?(?=$|[^0-9A-Za-z])/gi;
  const regexB =
    /(?:^|[^0-9A-Za-z])([0-9OoilL]{1,2})[-./\s]+([0-9OoilL]{1,2})[-./\s]+([0-9OoilL]{4})(?=$|[^0-9A-Za-z])/gi;

  const validateYearToken = (yearStr: string): boolean => yearStr.length === 4;

  let lineOffset = 0;
  lines.forEach((line) => {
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
            type: "hybrid",
            value: parsed.formatted,
          });
        }
      }
    }

    regexC_generalized.lastIndex = 0;
    while ((match = regexC_generalized.exec(line)) !== null) {
      if (validateYearToken(match[3])) {
        const coreMatch = match[1] + " " + match[2] + " " + match[3];
        const parsed = parseDateString(coreMatch);
        if (parsed) {
          matches.push({
            raw: match[0],
            startIndex: lineOffset + match.index,
            endIndex: lineOffset + match.index + match[0].length,
            type: "c_gen",
            value: parsed.formatted,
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
            type: "a",
            value: parsed.formatted,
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
            type: "b",
            value: parsed.formatted,
          });
        }
      }
    }

    lineOffset += line.length + 1;
  });

  const validMatches: CandidateMatch[] = [];
  for (const m of matches) {
    let isSubsumed = false;
    for (const other of matches) {
      if (m === other) continue;
      const isOverlap =
        (m.startIndex >= other.startIndex && m.startIndex < other.endIndex) ||
        (m.endIndex > other.startIndex && m.endIndex <= other.endIndex);
      if (isOverlap) {
        if (other.type === "hybrid" && m.type !== "hybrid") {
          isSubsumed = true;
          break;
        }
        if (other.raw.length > m.raw.length) {
          isSubsumed = true;
          break;
        }
        if (other.raw.length === m.raw.length && other.startIndex < m.startIndex) {
          isSubsumed = true;
          break;
        }
      }
    }
    if (!isSubsumed) validMatches.push(m);
  }

  const uniqueCandidates = new Map<string, CandidateMatch>();
  for (const m of validMatches) {
    const key = `${m.startIndex}-${m.endIndex}-${m.value}`;
    if (!uniqueCandidates.has(key)) uniqueCandidates.set(key, m);
  }

  const bDate = birthDateStr ? new Date(birthDateStr) : null;
  const eDate = expiryDateStr ? new Date(expiryDateStr) : null;
  const now = new Date();

  const distinctValues = Array.from(
    new Set(Array.from(uniqueCandidates.values()).map((m) => m.value))
  );

  const valid = distinctValues.filter((cand) => {
    if (cand === birthDateStr || cand === expiryDateStr) return false;
    const parts = cand.split("-").map((p) => parseInt(p, 10));
    if (parts.length !== 3 || parts[0] < 1900 || parts[0] > 2100) return false;
    const cDate = new Date(parts[0], parts[1] - 1, parts[2]);
    if (isNaN(cDate.getTime())) return false;
    if (cDate > now) return false;
    if (bDate && cDate <= bDate) return false;
    if (eDate && cDate >= eDate) return false;
    return true;
  });

  return valid.length === 1 ? valid[0] : null;
}

type IssueDateExtractionResult = ReturnType<typeof extractPassportIssueDate>;

export interface PassportOcrResult {
  ocrStatus: OcrStatus;
  ocrData: PassportOcrData;
  ocrDiagnostic?: any;
  ocrConfidence: number;
  validationErrors: string[];
}

const TARGET_LONG_EDGE = 2400;

async function fileToPageCanvases(file: File): Promise<{
  canvases: HTMLCanvasElement[];
  isPdf: boolean;
  previewDataUrl: string;
}> {
  const isPdf =
    file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");

  if (isPdf) {
    const arrayBuffer = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
    const canvases: HTMLCanvasElement[] = [];

    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const baseViewport = page.getViewport({ scale: 1.0 });
      const maxDim = Math.max(baseViewport.width, baseViewport.height);
      const scale = Math.min(3.0, Math.max(1.5, TARGET_LONG_EDGE / maxDim));
      const viewport = page.getViewport({ scale });

      const canvas = document.createElement("canvas");
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("PDF 페이지를 변환할 수 없습니다.");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport } as any).promise;
      canvases.push(canvas);
    }

    const previewDataUrl = canvases[0]
      ? canvasToDataUrl(canvases[0], 1200, 0.82)
      : "";
    return { canvases, isPdf: true, previewDataUrl };
  }

  // Standard image file -> keep original resolution up to 2400px long edge
  const canvas = await new Promise<HTMLCanvasElement>((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const longEdge = Math.max(img.width, img.height);
      const scale = longEdge > TARGET_LONG_EDGE ? TARGET_LONG_EDGE / longEdge : 1;
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const ctx = c.getContext("2d");
      if (!ctx) return reject(new Error("이미지 캔버스를 초기화할 수 없습니다."));
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      resolve(c);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("여권 이미지를 불러올 수 없습니다."));
    };
    img.src = url;
  });

  const previewDataUrl = canvasToDataUrl(canvas, 1200, 0.82);
  return { canvases: [canvas], isPdf: false, previewDataUrl };
}

function canvasToDataUrl(
  source: HTMLCanvasElement,
  maxLongEdge = 2400,
  quality = 0.86
): string {
  const longEdge = Math.max(source.width, source.height);
  if (longEdge <= maxLongEdge) {
    return source.toDataURL("image/jpeg", quality);
  }
  const scale = maxLongEdge / longEdge;
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(source.width * scale));
  c.height = Math.max(1, Math.round(source.height * scale));
  const ctx = c.getContext("2d");
  if (!ctx) return source.toDataURL("image/jpeg", quality);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(source, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", quality);
}

function rotateCanvas(source: HTMLCanvasElement, angleDeg: number): HTMLCanvasElement {
  const norm = ((angleDeg % 360) + 360) % 360;
  if (norm === 0) return source;

  const rad = (angleDeg * Math.PI) / 180;
  const sin = Math.abs(Math.sin(rad));
  const cos = Math.abs(Math.cos(rad));
  const outW = Math.round(source.width * cos + source.height * sin);
  const outH = Math.round(source.width * sin + source.height * cos);

  const canvas = document.createElement("canvas");
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext("2d");
  if (!ctx) return source;

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, outW, outH);
  ctx.translate(outW / 2, outH / 2);
  ctx.rotate(rad);
  ctx.drawImage(source, -source.width / 2, -source.height / 2);
  return canvas;
}

function createEnhancedOcrCanvas(
  source: HTMLCanvasElement,
  yStartRatio = 0,
  yEndRatio = 1
): HTMLCanvasElement {
  const sx = 0;
  const sy = Math.floor(source.height * yStartRatio);
  const sw = source.width;
  const sh = Math.max(1, Math.floor(source.height * (yEndRatio - yStartRatio)));

  const canvas = document.createElement("canvas");
  canvas.width = sw;
  canvas.height = sh;
  const ctx = canvas.getContext("2d");
  if (!ctx) return source;
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, sw, sh);

  // Mild grayscale + contrast stretch for crisp MRZ recognition without destroying light text
  const imgData = ctx.getImageData(0, 0, sw, sh);
  const data = imgData.data;
  const contrast = 1.25;
  const intercept = 128 * (1 - contrast);

  for (let i = 0; i < data.length; i += 4) {
    const gray = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    const adj = Math.max(0, Math.min(255, gray * contrast + intercept));
    data[i] = adj;
    data[i + 1] = adj;
    data[i + 2] = adj;
  }
  ctx.putImageData(imgData, 0, 0);
  return canvas;
}

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("이미지 변환에 실패했습니다."))),
      "image/jpeg",
      0.92
    );
  });
}

function scoreParsedMrz(parsed: ParsedMrz | null): number {
  if (!parsed) return -1;
  if (parsed.isValid) return 100;
  let score = 10;
  const v = parsed.fieldValidation || {};
  if (v.passportNumber) score += 20;
  if (v.birthDate) score += 20;
  if (v.passportExpiryDate) score += 20;
  if (v.composite) score += 20;
  return score;
}

function normalizeIsoDate(raw?: string): string {
  const s = String(raw || "").trim();
  if (!s) return "";
  const m = s.match(/(\d{4})[-./\s]+(\d{1,2})[-./\s]+(\d{1,2})/);
  if (m) {
    const y = parseInt(m[1], 10);
    const mo = parseInt(m[2], 10);
    const d = parseInt(m[3], 10);
    if (y >= 1900 && y <= 2100 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
      return `${m[1]}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    }
  }
  const parsed = parseDateString(s);
  return parsed ? parsed.formatted : "";
}

function normalizeSexValue(raw?: string): string {
  const s = String(raw || "").trim().toLowerCase();
  if (s === "m" || s === "male" || s === "남" || s === "남성") return "male";
  if (s === "f" || s === "female" || s === "여" || s === "여성") return "female";
  return s ? "other" : "";
}

function extractLocalIssueDateFromText(
  visualZoneText: string,
  birthDate?: string,
  expiryDate?: string,
  isChn = false
): IssueDateExtractionResult {
  const globalRes = extractGlobalEnglishIssueDate(visualZoneText, birthDate, expiryDate);
  if (globalRes.value) {
    return {
      value: globalRes.value,
      confidence: globalRes.confidence as any,
      warnings: [],
    };
  }

  if (!isChn) {
    const regexC =
      /\b([0-9OoilL]{1,2})[\s/|\\.-]+(JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|SEPT|OCT|NOV|DEC)\.?[\s/|\\.-]+([0-9OoilL]{4})\b/gi;
    const regexA =
      /\b([0-9OoilL]{4})[-./년年\s]+([0-9OoilL]{1,2})[-./월月\s]+([0-9OoilL]{1,2})(?:일日)?\b/gi;
    const regexB =
      /\b([0-9OoilL]{1,2})[-./\s]+([0-9OoilL]{1,2})[-./\s]+([0-9OoilL]{4})\b/gi;

    const rawCands: string[] = [];
    let m;
    while ((m = regexC.exec(visualZoneText)) !== null) rawCands.push(m[0]);
    while ((m = regexA.exec(visualZoneText)) !== null) rawCands.push(m[0]);
    while ((m = regexB.exec(visualZoneText)) !== null) rawCands.push(m[0]);

    const validCands = new Set<string>();
    for (const candText of rawCands) {
      const parsedDate = parseDateString(candText);
      if (parsedDate) {
        const [y, month, d] = parsedDate.formatted.split("-").map(Number);
        if (!isFutureDate(y, month, d)) {
          const candDateObj = new Date(y, month - 1, d);
          let skip = false;
          if (birthDate) {
            const [by, bm, bd] = birthDate.split("-").map(Number);
            if (candDateObj <= new Date(by, bm - 1, bd)) skip = true;
          }
          if (expiryDate) {
            const [ey, em, ed] = expiryDate.split("-").map(Number);
            if (candDateObj >= new Date(ey, em - 1, ed)) skip = true;
          }
          if (!skip) validCands.add(parsedDate.formatted);
        }
      }
    }

    if (validCands.size === 1) {
      return {
        value: Array.from(validCands)[0],
        confidence: "medium",
        warnings: ["여권 시각영역에서 발급일 후보를 복구했습니다."],
      };
    }
  }

  return { value: "", confidence: "low", warnings: [] };
}

function offsetLayoutBoxes(
  boxes: OcrLayoutBox[],
  yOffsetPx: number
): OcrLayoutBox[] {
  if (yOffsetPx === 0) return boxes;
  return boxes.map((b) => ({
    text: b.text,
    bbox: {
      x0: b.bbox.x0,
      y0: b.bbox.y0 + yOffsetPx,
      x1: b.bbox.x1,
      y1: b.bbox.y1 + yOffsetPx,
    },
  }));
}

function bboxToNormalized2d(
  bbox: { x0: number; y0: number; x1: number; y1: number },
  imgW: number,
  imgH: number
): [number, number, number, number] | null {
  if (imgW <= 0 || imgH <= 0) return null;
  return normalizeBox2d([
    (bbox.y0 / imgH) * 1000,
    (bbox.x0 / imgW) * 1000,
    (bbox.y1 / imgH) * 1000,
    (bbox.x1 / imgW) * 1000,
  ]);
}

function buildLocalPassportFieldLocations(
  parsed: ParsedMrz,
  issueDate: string,
  lines: OcrLayoutBox[],
  words: OcrLayoutBox[],
  imgW: number,
  imgH: number
): Record<string, OcrFieldLocation> {
  const out: Record<string, OcrFieldLocation> = {};
  const cleanAlphaNum = (s: string) => s.toUpperCase().replace(/[^A-Z0-9<]/g, "");

  // 1. Find real MRZ line1 and line2 bboxes
  const mrzRawParts = (parsed.mrzRaw || "").split(/\r?\n/).map(cleanAlphaNum).filter(Boolean);
  const mrz1Prefix = mrzRawParts[0]?.slice(0, 8) || "";
  const mrz2Key = parsed.passportNumber ? cleanAlphaNum(parsed.passportNumber).slice(0, 6) : "";

  let mrz1Line: OcrLayoutBox | null = null;
  let mrz2Line: OcrLayoutBox | null = null;

  for (const l of lines) {
    const c = cleanAlphaNum(l.text);
    if (!mrz1Line && mrz1Prefix.length >= 5 && c.includes(mrz1Prefix.slice(0, 5)) && c.includes("<<")) {
      mrz1Line = l;
    } else if (!mrz2Line && c.length >= 20 && ((mrz2Key.length >= 5 && c.includes(mrz2Key)) || /<[0-9]{6}[0-9][MF<][0-9]{6}/.test(c))) {
      mrz2Line = l;
    }
  }

  const mrz1Box = mrz1Line ? bboxToNormalized2d(mrz1Line.bbox, imgW, imgH) : null;
  const mrz2Box = mrz2Line ? bboxToNormalized2d(mrz2Line.bbox, imgW, imgH) : null;

  if (mrz1Box) {
    out.mrzLine1 = { imageIndex: 0, box_2d: mrz1Box };
    out.customerName = { imageIndex: 0, box_2d: mrz1Box };
  }
  if (mrz2Box) {
    out.mrzLine2 = { imageIndex: 0, box_2d: mrz2Box };
    out.passportNumber = { imageIndex: 0, box_2d: mrz2Box };
    out.nationality = { imageIndex: 0, box_2d: mrz2Box };
    out.customerBirthDate = { imageIndex: 0, box_2d: mrz2Box };
    out.customerGender = { imageIndex: 0, box_2d: mrz2Box };
    out.passportExpiryDate = { imageIndex: 0, box_2d: mrz2Box };
  }

  // 2. Refine passportNumber / issueDate using exact visual-zone word/line match if found
  const cleanDigits = (s: string) => s.replace(/\D/g, "");
  if (parsed.passportNumber) {
    const targetPNo = cleanAlphaNum(parsed.passportNumber);
    const hit = words.find((w) => {
      const cw = cleanAlphaNum(w.text);
      return cw.length >= 6 && (cw === targetPNo || cw.includes(targetPNo)) && (!mrz2Line || w.bbox.y1 < mrz2Line.bbox.y0 - 4);
    });
    const hitBox = hit ? bboxToNormalized2d(hit.bbox, imgW, imgH) : null;
    if (hitBox) out.passportNumber = { imageIndex: 0, box_2d: hitBox };
  }

  if (issueDate) {
    const parts = issueDate.split("-");
    if (parts.length === 3) {
      const [y, m, d] = parts;
      const monthNames = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
      const mName = monthNames[parseInt(m, 10) - 1] || "";
      const hitLine = lines.find((l) => {
        if (mrz1Line && l.bbox.y0 >= mrz1Line.bbox.y0 - 4) return false;
        const up = l.text.toUpperCase();
        const dig = cleanDigits(l.text);
        return (
          dig.includes(`${y}${m}${d}`) ||
          dig.includes(`${d}${m}${y}`) ||
          (mName && up.includes(mName) && up.includes(y) && (up.includes(String(parseInt(d, 10))) || up.includes(d)))
        );
      });
      const hitBox = hitLine ? bboxToNormalized2d(hitLine.bbox, imgW, imgH) : null;
      if (hitBox) out.passportIssueDate = { imageIndex: 0, box_2d: hitBox };
    }
  }

  return out;
}

function normalizeAiFieldLocations(
  raw: any,
  maxImageCount: number
): Record<string, OcrFieldLocation> {
  const out: Record<string, OcrFieldLocation> = {};
  if (!raw || typeof raw !== "object") return out;
  const keyMap: Record<string, string> = {
    fullName: "customerName",
    birthDate: "customerBirthDate",
    sex: "customerGender",
  };
  for (const [k, v] of Object.entries(raw)) {
    if (!v || typeof v !== "object") continue;
    const box = normalizeBox2d((v as any).box_2d);
    const idx =
      typeof (v as any).imageIndex === "number" && Number.isFinite((v as any).imageIndex)
        ? Math.floor((v as any).imageIndex)
        : 0;
    if (!box || idx < 0 || idx >= Math.max(1, maxImageCount)) continue;
    const mappedKey = keyMap[k] || k;
    out[mappedKey] = { imageIndex: idx, box_2d: box };
  }
  return out;
}

function buildUncertainFieldsFromMrz(
  parsed: ParsedMrz | null,
  issueDate: string
): string[] {
  const uncertain = new Set<string>();
  if (!parsed) {
    uncertain.add("passportNumber");
    uncertain.add("customerBirthDate");
    uncertain.add("passportExpiryDate");
    uncertain.add("customerName");
    uncertain.add("nationality");
    uncertain.add("customerGender");
  } else {
    const v = parsed.fieldValidation || {};
    if (v.passportNumber === false) uncertain.add("passportNumber");
    if (v.birthDate === false) uncertain.add("customerBirthDate");
    if (v.passportExpiryDate === false) uncertain.add("passportExpiryDate");
    if (v.composite === false) {
      if (!v.passportNumber) uncertain.add("passportNumber");
      if (!v.birthDate) uncertain.add("customerBirthDate");
      if (!v.passportExpiryDate) uncertain.add("passportExpiryDate");
    }
  }
  if (!issueDate) {
    uncertain.add("passportIssueDate");
  }
  return Array.from(uncertain);
}

/**
 * 2-Stage Passport OCR:
 * - Stage 1 (Free Browser Tesseract): full original image (~2400px), 0/90/180/270 + slight deskew,
 *   full-page + overlapping bands for A4 scans & PDF pages. If all 4 TD3 MRZ check digits pass -> return immediately WITHOUT AI!
 * - Stage 2 (AI Fallback via authenticated /api/ocr action="PASSPORT"): ONLY when Stage 1 fails
 *   to find MRZ or fails any check digit. Re-runs TD3 MRZ check digit verification on AI output.
 */
export async function processPassportOcr(
  file: File,
  onProgress?: (step: string, progress: number) => void,
  abortSignal?: AbortSignal
): Promise<PassportOcrResult> {
  let chnCrops: ChnRecoveryCropResult | null = null;
  const session = new OcrSession();

  const diagnostics: any = {
    generated: true,
    buildInfo: BUILD_INFO,
    createdAt: new Date().toISOString(),
    stage1Attempted: true,
    stage2AiTriggered: false,
    aborted: false,
    completed: false,
    safeErrors: [],
  };

  try {
    onProgress?.("문서 페이지 및 고해상도 이미지 준비 중...", 0.06);
    if (abortSignal?.aborted) throw new Error("OCR cancelled");

    const { canvases, isPdf, previewDataUrl } = await fileToPageCanvases(file);
    if (canvases.length === 0) {
      throw new Error("문서에서 페이지를 읽지 못했습니다.");
    }

    const progressCallback = (update: OcrProgressUpdate) => {
      // Keep progress bounded cleanly during Stage 1
      const scaled = 0.1 + Math.min(0.55, update.progress * 0.55);
      onProgress?.(update.status, scaled);
    };

    if (abortSignal?.aborted) throw new Error("OCR cancelled");
    await session.init("eng", progressCallback);

    // --- Stage 1: Free Local Browser Tesseract across all pages, orientations & bands ---
    let bestParsed: ParsedMrz | null = null;
    let bestScore = -1;
    let bestVisualText = "";
    let bestMatchedCanvas: HTMLCanvasElement = canvases[0];
    let bestMatchedLines: OcrLayoutBox[] = [];
    let bestMatchedWords: OcrLayoutBox[] = [];
    let matchedOrientation = 0;

    const primaryAngles = [0, 90, 180, 270];
    const deskewAngles = [-4, 4];

    outerLoop: for (let pIdx = 0; pIdx < canvases.length; pIdx++) {
      const pageCanvas = canvases[pIdx];
      const pageLabel = canvases.length > 1 ? ` (${pIdx + 1}/${canvases.length}페이지)` : "";

      for (let aIdx = 0; aIdx < primaryAngles.length; aIdx++) {
        const angle = primaryAngles[aIdx];
        if (abortSignal?.aborted) throw new Error("OCR cancelled");

        const progressFrac =
          0.12 + ((pIdx * 4 + aIdx) / Math.max(1, canvases.length * 4)) * 0.48;
        onProgress?.(`무료 브라우저 인식 분석 중${pageLabel} (${angle}°)...`, progressFrac);

        const rotated = rotateCanvas(pageCanvas, angle);

        // Full-image pass (never restricted to bottom 30%)
        const fullEnhanced = createEnhancedOcrCanvas(rotated, 0, 1);
        const fullBlob = await canvasToBlob(fullEnhanced);
        const fullRes = await session.recognizeWithLayout(fullBlob, {}, abortSignal);
        const fullText = fullRes.text;
        const fullParsed = parseTd3Mrz(fullText);
        const fullScore = scoreParsedMrz(fullParsed);

        if (fullScore > bestScore) {
          bestScore = fullScore;
          bestParsed = fullParsed;
          bestVisualText = fullText;
          bestMatchedCanvas = rotated;
          bestMatchedLines = fullRes.lines;
          bestMatchedWords = fullRes.words;
          matchedOrientation = angle;
        }
        if (fullParsed?.isValid) {
          break outerLoop;
        }

        // For A4/tall scans or uncropped photos, also search 3 overlapping bands across the whole page
        const aspect = Math.max(rotated.width, rotated.height) / Math.max(1, Math.min(rotated.width, rotated.height));
        if (aspect >= 1.2) {
          const bands: Array<[number, number]> = [
            [0.0, 0.48],
            [0.26, 0.74],
            [0.52, 1.0],
          ];
          for (const [y0, y1] of bands) {
            if (abortSignal?.aborted) throw new Error("OCR cancelled");
            const bandCanvas = createEnhancedOcrCanvas(rotated, y0, y1);
            const bandBlob = await canvasToBlob(bandCanvas);
            const bandRes = await session.recognizeWithLayout(bandBlob, {}, abortSignal);
            const bandText = bandRes.text;
            const bandParsed = parseTd3Mrz(bandText);
            const bandScore = scoreParsedMrz(bandParsed);
            const bandYOffset = Math.floor(rotated.height * y0);

            if (bandScore > bestScore) {
              bestScore = bandScore;
              bestParsed = bandParsed;
              bestVisualText = fullText + "\n" + bandText;
              bestMatchedCanvas = rotated;
              bestMatchedLines = [...fullRes.lines, ...offsetLayoutBoxes(bandRes.lines, bandYOffset)];
              bestMatchedWords = [...fullRes.words, ...offsetLayoutBoxes(bandRes.words, bandYOffset)];
              matchedOrientation = angle;
            }
            if (bandParsed?.isValid) {
              break outerLoop;
            }
          }
        }
      }

      // Slight deskew pass on 0° if still not valid
      if (!bestParsed?.isValid) {
        for (const skew of deskewAngles) {
          if (abortSignal?.aborted) throw new Error("OCR cancelled");
          onProgress?.(`기울기 보정 인식 중${pageLabel} (${skew > 0 ? `+${skew}` : skew}°)...`, 0.64);
          const skewed = rotateCanvas(pageCanvas, skew);
          const enhanced = createEnhancedOcrCanvas(skewed, 0, 1);
          const blob = await canvasToBlob(enhanced);
          const skewRes = await session.recognizeWithLayout(blob, {}, abortSignal);
          const text = skewRes.text;
          const parsed = parseTd3Mrz(text);
          const score = scoreParsedMrz(parsed);
          if (score > bestScore) {
            bestScore = score;
            bestParsed = parsed;
            bestVisualText = text;
            bestMatchedCanvas = skewed;
            bestMatchedLines = skewRes.lines;
            bestMatchedWords = skewRes.words;
            matchedOrientation = skew;
          }
          if (parsed?.isValid) {
            break outerLoop;
          }
        }
      }
    }

    // --- If Stage 1 passed ALL 4 check digits: finish locally WITHOUT calling AI! ---
    if (bestParsed && bestParsed.isValid) {
      onProgress?.("여권 발급일 확인 중...", 0.85);
      const isChn = bestParsed.nationality === "CHN" || bestParsed.mrzRaw.includes("CHN");
      let issueDateResult = extractLocalIssueDateFromText(
        bestVisualText,
        bestParsed.birthDate,
        bestParsed.passportExpiryDate,
        isChn
      );

      // Strict Chinese-Passport local recovery gate (image only)
      if ((!issueDateResult.value || issueDateResult.confidence === "low") && isChn && !isPdf && !abortSignal?.aborted) {
        try {
          const matchedBlob = await canvasToBlob(bestMatchedCanvas);
          const matchedFile = new File([matchedBlob], "passport_oriented.jpg", { type: "image/jpeg" });
          chnCrops = await createChnRecoveryCrops(matchedFile);
          if (chnCrops) {
            const tryChnBlob = async (blob: Blob, psm: string, useWhitelist: boolean) => {
              if (abortSignal?.aborted) return null;
              const prev = await session.getParameters();
              const opts: any = { tessedit_pageseg_mode: psm };
              if (useWhitelist) {
                opts.tessedit_char_whitelist = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz/.- ";
              }
              try {
                await session.setParameters(opts);
                const t = await session.recognize(blob, {}, abortSignal);
                const r = extractPassportIssueDate(t, bestParsed?.passportExpiryDate);
                if (!r.value && bestParsed?.birthDate && bestParsed?.passportExpiryDate) {
                  const strictCand = extractStrictChnRecoveryCandidate(
                    t,
                    bestParsed.birthDate,
                    bestParsed.passportExpiryDate
                  );
                  if (strictCand) {
                    r.value = strictCand;
                    r.confidence = "medium";
                    r.warnings = [];
                  }
                }
                return r;
              } finally {
                await session.setParameters({
                  tessedit_pageseg_mode: prev.tessedit_pageseg_mode || "3",
                  tessedit_char_whitelist: prev.tessedit_char_whitelist || "",
                });
              }
            };

            let rec = await tryChnBlob(chnCrops.labelAndDateBlob, "11", false);
            if (!rec?.value) rec = await tryChnBlob(chnCrops.redChannelLabelAndDateBlob, "11", false);
            if (!rec?.value) rec = await tryChnBlob(chnCrops.narrowRowBlob, "7", true);
            if (!rec?.value) rec = await tryChnBlob(chnCrops.redChannelNarrowRowBlob, "7", true);
            if (rec?.value) {
              issueDateResult = rec;
            }
          }
        } catch {
          // Local CHN recovery is optional; keep empty issue date highlighted for manual review
        }
      }

      const orientedPreview =
        matchedOrientation !== 0
          ? canvasToDataUrl(bestMatchedCanvas, 1200, 0.82)
          : previewDataUrl;

      const localFieldLocations = buildLocalPassportFieldLocations(
        bestParsed,
        issueDateResult.value,
        bestMatchedLines,
        bestMatchedWords,
        bestMatchedCanvas.width,
        bestMatchedCanvas.height
      );

      const uncertainFields = buildUncertainFieldsFromMrz(bestParsed, issueDateResult.value);
      diagnostics.completed = true;
      diagnostics.recognitionSource = "local";
      diagnostics.matchedOrientation = matchedOrientation;

      onProgress?.("무료 인식 완료", 1.0);
      return {
        ocrStatus: "completed",
        ocrDiagnostic: diagnostics,
        ocrData: {
          fullName: bestParsed.fullName,
          surname: bestParsed.surname,
          givenNames: bestParsed.givenNames,
          birthDate: bestParsed.birthDate,
          nationality: bestParsed.nationality,
          sex: bestParsed.sex,
          passportNumber: bestParsed.passportNumber,
          passportExpiryDate: bestParsed.passportExpiryDate,
          passportIssueDate: issueDateResult.value,
          passportIssueDateConfidence: issueDateResult.value ? issueDateResult.confidence : "low",
          passportIssueDateWarnings: issueDateResult.warnings,
          mrzRaw: bestParsed.mrzRaw,
          mrzValid: true,
          fieldValidation: bestParsed.fieldValidation,
          fieldConfidence: bestParsed.fieldConfidence,
          fieldLocations: localFieldLocations,
          recognitionSource: "local",
          uncertainFields,
          previewDataUrl: orientedPreview,
          previewImages: [orientedPreview],
        },
        ocrConfidence: 95,
        validationErrors: [],
      };
    }

    // --- Stage 2: AI Fallback (ONLY triggered because Stage 1 failed MRZ or check digits) ---
    if (abortSignal?.aborted) throw new Error("OCR cancelled");
    diagnostics.stage2AiTriggered = true;
    onProgress?.("무료 인식에서 MRZ 검증 실패 · AI 보조 인식 실행 중...", 0.72);

    const aiImages = canvases.map((c) => canvasToDataUrl(c, 2200, 0.86));

    let aiResponseData: any = null;
    let aiFailureMsg: string | null = null;
    let aiFailureReason: "auth_error" | "server_error" | null = null;

    try {
      const controller = new AbortController();
      const timeoutId = window.setTimeout(() => controller.abort(), 50000);
      const onExternalAbort = () => controller.abort();
      abortSignal?.addEventListener("abort", onExternalAbort, { once: true });

      let res: Response;
      try {
        res = await fetchOcrApi("/api/ocr", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "PASSPORT",
            images: aiImages,
          }),
          signal: controller.signal,
        });
      } finally {
        window.clearTimeout(timeoutId);
        abortSignal?.removeEventListener("abort", onExternalAbort);
      }

      if (res.status === 401 || res.status === 403) {
        aiFailureReason = "auth_error";
        aiFailureMsg = getOcrAuthErrorMessage(res.status);
      } else {
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.success) {
          aiFailureReason = "server_error";
          aiFailureMsg =
            json?.message || json?.error || `AI 여권 인식 서버 오류 (${res.status})`;
        } else {
          aiResponseData = json.data || {};
        }
      }
    } catch (aiErr: any) {
      if (abortSignal?.aborted) throw new Error("OCR cancelled");
      if (aiErr instanceof OcrApiAuthError) {
        aiFailureReason = "auth_error";
        aiFailureMsg = aiErr.message;
      } else {
        aiFailureReason = "server_error";
        aiFailureMsg =
          aiErr?.name === "AbortError"
            ? "AI 여권 인식 응답 시간이 초과되었습니다."
            : aiErr?.message || "AI 여권 인식 서버 연결에 실패했습니다.";
      }
    }

    // If AI returned data, validate its MRZ with parseTd3Mrz
    if (aiResponseData) {
      const combinedMrzText = [aiResponseData.mrzLine1, aiResponseData.mrzLine2]
        .filter(Boolean)
        .join("\n");
      const aiMrzParsed = combinedMrzText ? parseTd3Mrz(combinedMrzText) : null;

      // Pick best MRZ parse between AI and Stage 1
      const activeMrz =
        scoreParsedMrz(aiMrzParsed) >= scoreParsedMrz(bestParsed)
          ? aiMrzParsed
          : bestParsed;

      const finalPassportNumber =
        (activeMrz?.fieldValidation?.passportNumber ? activeMrz.passportNumber : "") ||
        aiResponseData.passportNumber ||
        activeMrz?.passportNumber ||
        "";
      const finalBirthDate =
        (activeMrz?.fieldValidation?.birthDate ? activeMrz.birthDate : "") ||
        normalizeIsoDate(aiResponseData.birthDate) ||
        activeMrz?.birthDate ||
        "";
      const finalExpiryDate =
        (activeMrz?.fieldValidation?.passportExpiryDate ? activeMrz.passportExpiryDate : "") ||
        normalizeIsoDate(aiResponseData.passportExpiryDate) ||
        activeMrz?.passportExpiryDate ||
        "";
      const finalFullName =
        activeMrz?.fullName ||
        aiResponseData.fullName ||
        [aiResponseData.surname, aiResponseData.givenNames].filter(Boolean).join(" ").trim() ||
        "";
      const finalNationality =
        activeMrz?.nationality || String(aiResponseData.nationality || "").trim().toUpperCase();
      const finalSex =
        activeMrz?.sex || normalizeSexValue(aiResponseData.sex);
      const finalIssueDate = normalizeIsoDate(aiResponseData.passportIssueDate);

      const hasAnyReadableValue = Boolean(
        finalPassportNumber || finalFullName || finalBirthDate || finalExpiryDate
      );

      if (!hasAnyReadableValue) {
        diagnostics.completed = true;
        diagnostics.recognitionSource = "ai";
        return {
          ocrStatus: "failed",
          ocrDiagnostic: diagnostics,
          ocrData: {
            recognitionSource: "ai",
            failureReason: "mrz_not_found",
            previewDataUrl,
          },
          ocrConfidence: 0,
          validationErrors: [
            "여권 MRZ(하단 2줄)와 인적사항을 찾지 못했습니다. 여권 인적사항 면이 포함된 파일인지 확인해 주세요.",
          ],
        };
      }

      const allCheckDigitsValid = Boolean(activeMrz?.isValid);
      const fieldValidation: Record<string, boolean> = activeMrz?.fieldValidation || {
        passportNumber: false,
        birthDate: false,
        passportExpiryDate: false,
        composite: false,
        name: false,
        nationality: false,
      };
      const uncertainFields = buildUncertainFieldsFromMrz(activeMrz, finalIssueDate);

      const validationErrors: string[] = [];
      if (!activeMrz) {
        validationErrors.push(
          "여권 MRZ 체크숫자를 확인하지 못했습니다. 읽힌 값을 노란색 항목 중심으로 직접 확인해 주세요."
        );
      } else if (!activeMrz.isValid) {
        validationErrors.push(...activeMrz.validationErrors);
      }

      diagnostics.completed = true;
      diagnostics.recognitionSource = "ai";
      diagnostics.mrzValid = allCheckDigitsValid;
      onProgress?.("AI 인식 완료", 1.0);

      const aiFieldLocations = normalizeAiFieldLocations(
        aiResponseData.fieldLocations,
        aiImages.length
      );
      const aiPreviewImages = canvases.map((c) => canvasToDataUrl(c, 1400, 0.84));

      return {
        ocrStatus: allCheckDigitsValid ? "completed" : "needs_review",
        ocrDiagnostic: diagnostics,
        ocrData: {
          fullName: finalFullName,
          surname: activeMrz?.surname || aiResponseData.surname || "",
          givenNames: activeMrz?.givenNames || aiResponseData.givenNames || "",
          birthDate: finalBirthDate,
          nationality: finalNationality,
          sex: finalSex,
          passportNumber: finalPassportNumber,
          passportExpiryDate: finalExpiryDate,
          passportIssueDate: finalIssueDate,
          passportIssueDateConfidence: finalIssueDate ? "medium" : "low",
          passportIssueDateWarnings: finalIssueDate
            ? []
            : ["발급일을 읽지 못했습니다. 원본 여권을 보고 직접 입력해 주세요."],
          mrzRaw: activeMrz?.mrzRaw || combinedMrzText || undefined,
          mrzValid: allCheckDigitsValid,
          fieldValidation,
          fieldConfidence: activeMrz?.fieldConfidence,
          fieldLocations: aiFieldLocations,
          recognitionSource: "ai",
          uncertainFields,
          failureReason: allCheckDigitsValid ? undefined : "checksum_mismatch",
          previewDataUrl: aiPreviewImages[0] || previewDataUrl,
          previewImages: aiPreviewImages,
        },
        ocrConfidence: allCheckDigitsValid ? 92 : 55,
        validationErrors,
      };
    }

    // AI failed (auth or server error): if Stage 1 had partial MRZ, still let staff review it with yellow highlights!
    if (bestParsed) {
      const localIssue = extractLocalIssueDateFromText(
        bestVisualText,
        bestParsed.birthDate,
        bestParsed.passportExpiryDate,
        bestParsed.nationality === "CHN"
      );
      const uncertainFields = buildUncertainFieldsFromMrz(bestParsed, localIssue.value);
      const errors = [
        ...(aiFailureMsg ? [`AI 보조 인식 실패: ${aiFailureMsg}`] : []),
        ...bestParsed.validationErrors,
      ];

      diagnostics.completed = true;
      diagnostics.recognitionSource = "local";
      onProgress?.("부분 인식 결과 준비 완료", 1.0);

      const partialLocations = buildLocalPassportFieldLocations(
        bestParsed,
        localIssue.value,
        bestMatchedLines,
        bestMatchedWords,
        bestMatchedCanvas.width,
        bestMatchedCanvas.height
      );
      const partialPreview =
        matchedOrientation !== 0
          ? canvasToDataUrl(bestMatchedCanvas, 1200, 0.82)
          : previewDataUrl;

      return {
        ocrStatus: "needs_review",
        ocrDiagnostic: diagnostics,
        ocrData: {
          fullName: bestParsed.fullName,
          surname: bestParsed.surname,
          givenNames: bestParsed.givenNames,
          birthDate: bestParsed.birthDate,
          nationality: bestParsed.nationality,
          sex: bestParsed.sex,
          passportNumber: bestParsed.passportNumber,
          passportExpiryDate: bestParsed.passportExpiryDate,
          passportIssueDate: localIssue.value,
          passportIssueDateConfidence: localIssue.value ? localIssue.confidence : "low",
          passportIssueDateWarnings: localIssue.warnings,
          mrzRaw: bestParsed.mrzRaw,
          mrzValid: false,
          fieldValidation: bestParsed.fieldValidation,
          fieldConfidence: bestParsed.fieldConfidence,
          fieldLocations: partialLocations,
          recognitionSource: "local",
          uncertainFields,
          failureReason: aiFailureReason || "checksum_mismatch",
          aiErrorMessage: aiFailureMsg || undefined,
          previewDataUrl: partialPreview,
          previewImages: [partialPreview],
        },
        ocrConfidence: 40,
        validationErrors: errors,
      };
    }

    // Neither Stage 1 nor Stage 2 found anything -> report the REAL cause
    diagnostics.completed = true;
    return {
      ocrStatus: "failed",
      ocrDiagnostic: diagnostics,
      ocrData: {
        failureReason: aiFailureReason || "mrz_not_found",
        aiErrorMessage: aiFailureMsg || undefined,
        previewDataUrl,
      },
      ocrConfidence: 0,
      validationErrors: [
        aiFailureMsg ||
          "여권 MRZ(하단 2줄)를 찾지 못했습니다. 여권 인적사항 면이 포함된 파일인지 확인해 주세요.",
      ],
    };
  } catch (err: any) {
    if (err?.message === "OCR cancelled") {
      diagnostics.aborted = true;
      throw err;
    }
    diagnostics.safeErrors.push(err?.message || "OCR processing error");
    return {
      ocrStatus: "failed",
      ocrDiagnostic: diagnostics,
      ocrData: {
        failureReason: err instanceof OcrApiAuthError ? "auth_error" : "server_error",
      },
      ocrConfidence: 0,
      validationErrors: [
        err instanceof Error ? err.message : "여권 분석 중 오류가 발생했습니다.",
      ],
    };
  } finally {
    if (chnCrops) cleanupChnRecoveryCrops(chnCrops);
    await session.terminate();
  }
}
