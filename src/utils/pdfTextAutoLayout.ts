import { PdfFieldAlign, PdfFieldMapping } from "../types/pdfMapping";
import { FontInterface, wrapText } from "./pdfTextLayout";

export interface PdfBoundingBox {
  boxLeft: number;
  boxRight: number;
  boxTop: number;
  boxBottom: number;
  boxWidth: number;
  boxHeight: number;
  boxCenterX: number;
  boxCenterY: number;
}

export interface CalculatedLinePlacement {
  text: string;
  x: number; // PDF coordinate x (baseline start)
  y: number; // PDF coordinate y (baseline)
  width: number;
  lineIndex: number;
  isWithinBox: boolean; // False if baseline is below the box bottom
}

export interface CalculatedTextLayout {
  lines: string[];
  fontSize: number;
  lineHeight: number;
  totalHeight: number;
  box: PdfBoundingBox;
  paddingX: number;
  paddingY: number;
  usableWidth: number;
  usableHeight: number;
  isOverflow: boolean;
  overflowWarning?: string;
  linePlacements: CalculatedLinePlacement[];
}

export interface CalculateAutoTextLayoutOptions {
  maxFontSize?: number;
  minFontSize?: number;
  paddingX?: number;
  paddingY?: number;
  lineHeightRatio?: number;
}

/**
 * Derives the PDF space bounding box from a PdfFieldMapping.
 * When a field is created or edited by dragging an area:
 * - boxTop = field.y + (field.fontSize || 10)
 * - boxBottom = boxTop - field.maxHeight
 * - boxLeft = aligned according to field.align
 */
export function getFieldBoundingBox(field: {
  x: number;
  y: number;
  maxWidth?: number;
  maxHeight?: number;
  fontSize?: number;
  align?: PdfFieldAlign;
}): PdfBoundingBox {
  const boxWidth = field.maxWidth ?? 100;
  const boxHeight = field.maxHeight ?? 20;
  const baseFontSize = field.fontSize ?? 10;

  let boxLeft = field.x;
  if (field.align === "center") {
    boxLeft = field.x - boxWidth / 2;
  } else if (field.align === "right") {
    boxLeft = field.x - boxWidth;
  }
  const boxRight = boxLeft + boxWidth;
  const boxTop = field.y + baseFontSize;
  const boxBottom = boxTop - boxHeight;
  const boxCenterX = (boxLeft + boxRight) / 2;
  const boxCenterY = (boxTop + boxBottom) / 2;

  return {
    boxLeft,
    boxRight,
    boxTop,
    boxBottom,
    boxWidth,
    boxHeight,
    boxCenterX,
    boxCenterY,
  };
}

/**
 * Calculates optimal font size, line wrapping, vertical centering, and exact
 * coordinates for text placement inside a PDF field's bounding box.
 *
 * Rules:
 * 1. Starts from configured maxFontSize (default: field.fontSize or 10pt) - prevents short text from blowing up.
 * 2. Wraps naturally when exceeding usable width.
 * 3. If wrapped block height exceeds usable height, decrements font size by 0.5pt and re-calculates wrapping.
 * 4. Korean text wraps naturally even for long strings without spaces.
 * 5. User-entered explicit newlines (\n) are strictly preserved.
 * 6. Multi-line text is vertically centered as a coherent bundle when verticalAlign is "middle".
 * 7. Applies small inner margins (paddingX, paddingY).
 * 8. If minimum font size is reached and text still overflows:
 *    - flags isOverflow: true
 *    - does not truncate characters
 *    - provides isWithinBox flags to prevent leaking lines outside bounding box in PDF generation.
 */
export function calculateAutoTextLayout(
  text: string,
  field: {
    x: number;
    y: number;
    maxWidth?: number;
    maxHeight?: number;
    fontSize?: number;
    lineHeight?: number;
    align?: PdfFieldAlign;
    verticalAlign?: "top" | "middle" | "bottom";
  },
  font: FontInterface,
  options?: CalculateAutoTextLayoutOptions
): CalculatedTextLayout {
  const box = getFieldBoundingBox(field);

  // Inner padding (default 2.5pt horizontal, 2.0pt vertical, clamped for tiny boxes)
  const defaultPadX = Math.min(2.5, box.boxWidth * 0.08);
  const defaultPadY = Math.min(2.0, box.boxHeight * 0.08);

  const paddingX = options?.paddingX !== undefined ? options.paddingX : defaultPadX;
  const paddingY = options?.paddingY !== undefined ? options.paddingY : defaultPadY;

  const usableWidth = Math.max(1, box.boxWidth - paddingX * 2);
  const usableHeight = Math.max(1, box.boxHeight - paddingY * 2);

  const maxFontSize = options?.maxFontSize ?? field.fontSize ?? 10;
  const minFontSize = options?.minFontSize ?? 5.5;
  const lineHeightRatio = options?.lineHeightRatio ?? 1.25;

  const rawText = text ?? "";

  // Iterative search from maxFontSize down to minFontSize
  let currentFontSize = maxFontSize;
  let bestFitLines: string[] | null = null;
  let bestFitFontSize = maxFontSize;
  let bestFitLineHeight = Math.round(maxFontSize * lineHeightRatio * 10) / 10;
  let bestFitTotalHeight = maxFontSize;
  let isOverflow = false;

  while (currentFontSize >= minFontSize - 0.01) {
    const currentLineHeight = Math.round(currentFontSize * lineHeightRatio * 10) / 10;
    const lines = wrapText(rawText, usableWidth, currentFontSize, font);

    // Block height from top of first line glyphs to bottom of last line glyphs
    const blockHeight = (lines.length - 1) * currentLineHeight + currentFontSize;

    // Check width bounds for each line
    let fitsWidth = true;
    for (const line of lines) {
      if (!line) continue;
      const w = font.widthOfTextAtSize(line, currentFontSize);
      if (w > usableWidth + 0.2) {
        fitsWidth = false;
        break;
      }
    }

    const fitsHeight = blockHeight <= usableHeight + 0.2;

    if (fitsWidth && fitsHeight) {
      bestFitLines = lines;
      bestFitFontSize = currentFontSize;
      bestFitLineHeight = currentLineHeight;
      bestFitTotalHeight = blockHeight;
      isOverflow = false;
      break;
    }

    // Decrement font size by 0.5pt
    currentFontSize = Math.round((currentFontSize - 0.5) * 10) / 10;
  }

  // If even minFontSize overflows
  if (!bestFitLines) {
    const minLineHeight = Math.round(minFontSize * lineHeightRatio * 10) / 10;
    bestFitLines = wrapText(rawText, usableWidth, minFontSize, font);
    bestFitFontSize = minFontSize;
    bestFitLineHeight = minLineHeight;
    bestFitTotalHeight = (bestFitLines.length - 1) * minLineHeight + minFontSize;
    isOverflow = bestFitTotalHeight > usableHeight + 0.2;
  }

  const numLines = bestFitLines.length;
  const verticalAlign = field.verticalAlign || "middle";

  // Calculate vertical baseline anchor for line 0
  let startBaselineY: number;
  if (verticalAlign === "top") {
    // Top-aligned: first line baseline sits below boxTop with padding and font ascent
    startBaselineY = box.boxTop - paddingY - bestFitFontSize * 0.8;
  } else if (verticalAlign === "bottom") {
    // Bottom-aligned: last line baseline sits above boxBottom with padding
    startBaselineY = box.boxBottom + paddingY + (numLines - 1) * bestFitLineHeight + bestFitFontSize * 0.2;
  } else {
    // Middle-aligned: center the entire multi-line bundle around boxCenterY
    // Font glyph visual center is approximately at baseline + fontSize * 0.35
    const baselineCenterY = box.boxCenterY - bestFitFontSize * 0.35;
    startBaselineY = baselineCenterY + ((numLines - 1) * bestFitLineHeight) / 2;
  }

  // Calculate exact coordinates for each line
  const align = field.align || "left";
  const linePlacements: CalculatedLinePlacement[] = [];

  for (let i = 0; i < numLines; i++) {
    const line = bestFitLines[i];
    const lineY = startBaselineY - i * bestFitLineHeight;
    const lineWidth = line ? font.widthOfTextAtSize(line, bestFitFontSize) : 0;

    let lineX: number;
    if (align === "center") {
      lineX = box.boxCenterX - lineWidth / 2;
    } else if (align === "right") {
      lineX = box.boxRight - paddingX - lineWidth;
    } else {
      // left
      lineX = box.boxLeft + paddingX;
    }

    // A line is within the box if its baseline is within the box margin, or always include the primary line
    const isWithinBox = i === 0 || lineY >= box.boxBottom - 3;

    linePlacements.push({
      text: line,
      x: lineX,
      y: lineY,
      width: lineWidth,
      lineIndex: i,
      isWithinBox,
    });
  }

  return {
    lines: bestFitLines,
    fontSize: bestFitFontSize,
    lineHeight: bestFitLineHeight,
    totalHeight: bestFitTotalHeight,
    box,
    paddingX,
    paddingY,
    usableWidth,
    usableHeight,
    isOverflow,
    overflowWarning: isOverflow
      ? `최소 글자 크기(${minFontSize}pt)에서도 내용이 영역을 초과합니다.`
      : undefined,
    linePlacements,
  };
}
