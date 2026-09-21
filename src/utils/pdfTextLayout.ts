export interface FontInterface {
  widthOfTextAtSize(text: string, size: number): number;
}

export interface PdfTextLayoutOptions {
  maxWidth?: number;
  maxHeight?: number;
  initialFontSize?: number;
  minFontSize?: number;
  maxFontSize?: number;
  lineHeight?: number;
  paddingX?: number;
  paddingY?: number;
  align?: "left" | "center" | "right";
  verticalAlign?: "top" | "middle" | "bottom";
  x?: number;
  y?: number;
}

export interface RenderablePdfLine {
  text: string;
  x: number;
  y: number;
  fits: boolean;
}

export interface PdfTextLayoutResult {
  lines: string[];
  fontSize: number;
  lineHeight: number;
  totalHeight: number;
  maxLineWidth: number;
  isOverflow: boolean;
  paddingX: number;
  paddingY: number;
  boxLeft: number;
  boxTop: number;
  boxBottom: number;
  boxWidth: number;
  boxHeight: number;
  lineBaselines: number[];
  lineXPositions: number[];
  renderableLines: RenderablePdfLine[];
  warning?: string;
}

/**
 * Wraps a single line of text (without newlines) based on a maximum width in points.
 * Prioritizes word-based wrapping on spaces, falling back to character-based wrapping for oversized or unbroken strings.
 */
export function wrapSingleLine(
  line: string,
  maxWidth: number,
  fontSize: number,
  font: FontInterface
): string[] {
  if (!line) return [""];
  if (maxWidth <= 0) return [line];

  const result: string[] = [];
  // Split by whitespace to get tokens, preserving the spaces themselves
  const tokens = line.split(/(\s+)/);
  let currentLine = "";

  for (const token of tokens) {
    if (!token) continue;

    // Check if adding the whole token fits in the current line
    const testLine = currentLine ? currentLine + token : token;
    const testWidth = font.widthOfTextAtSize(testLine, fontSize);

    if (testWidth <= maxWidth) {
      currentLine = testLine;
    } else {
      // If the token is whitespace and doesn't fit, wrap by starting a new line
      if (/^\s+$/.test(token)) {
        if (currentLine) {
          result.push(currentLine.trimEnd());
          currentLine = "";
        }
        continue;
      }

      // If it's a word token and doesn't fit
      if (!currentLine) {
        // The word itself exceeds the maxWidth on an empty line, split by character
        const chars = Array.from(token);
        let activeWord = "";
        for (const char of chars) {
          const testWord = activeWord + char;
          const w = font.widthOfTextAtSize(testWord, fontSize);
          if (w <= maxWidth) {
            activeWord = testWord;
          } else {
            if (activeWord) {
              result.push(activeWord.trimEnd());
            }
            activeWord = char;
            // Guard: if a single character is wider than maxWidth, push it anyway to prevent infinite loops
            if (font.widthOfTextAtSize(char, fontSize) > maxWidth) {
              result.push(char);
              activeWord = "";
            }
          }
        }
        if (activeWord) {
          currentLine = activeWord;
        }
      } else {
        // Current line has text. If whole word fits on next line, wrap the word:
        const wordWidth = font.widthOfTextAtSize(token, fontSize);
        if (wordWidth <= maxWidth) {
          result.push(currentLine.trimEnd());
          currentLine = token;
        } else {
          // Token is long/unbroken and exceeds maxWidth by itself.
          // Fill current line with as many characters as can fit, then wrap remaining.
          const chars = Array.from(token);
          let i = 0;
          while (i < chars.length && font.widthOfTextAtSize(currentLine + chars[i], fontSize) <= maxWidth) {
            currentLine += chars[i];
            i++;
          }
          result.push(currentLine.trimEnd());
          currentLine = "";

          const remaining = chars.slice(i);
          let activeWord = "";
          for (const char of remaining) {
            const testWord = activeWord + char;
            const cw = font.widthOfTextAtSize(testWord, fontSize);
            if (cw <= maxWidth) {
              activeWord = testWord;
            } else {
              if (activeWord) {
                result.push(activeWord.trimEnd());
              }
              activeWord = char;
              if (font.widthOfTextAtSize(char, fontSize) > maxWidth) {
                result.push(char);
                activeWord = "";
              }
            }
          }
          if (activeWord) {
            currentLine = activeWord;
          }
        }
      }
    }
  }

  if (currentLine) {
    result.push(currentLine.trimEnd());
  }

  return result.length > 0 ? result : [""];
}

/**
 * Wraps a multi-line string containing explicit newlines (\n) to fit a maxWidth.
 */
export function wrapText(
  text: string,
  maxWidth: number | undefined,
  fontSize: number,
  font: FontInterface
): string[] {
  if (!text) return [""];
  if (maxWidth === undefined || maxWidth <= 0) {
    return text.split(/\r?\n/);
  }

  const lines = text.split(/\r?\n/);
  const allWrappedLines: string[] = [];

  for (const line of lines) {
    if (line === "") {
      allWrappedLines.push("");
    } else {
      const wrapped = wrapSingleLine(line, maxWidth, fontSize, font);
      allWrappedLines.push(...wrapped);
    }
  }

  return allWrappedLines;
}

export const wrapKoreanText = wrapText;

/**
 * Calculates optimal font size, line breaks, vertical centering, and bounding checks
 * to fit text inside a specified output area.
 */
export function computePdfTextLayout(
  text: string,
  options: PdfTextLayoutOptions,
  font: FontInterface
): PdfTextLayoutResult {
  const {
    maxWidth = 100,
    maxHeight = 22,
    initialFontSize = 10,
    minFontSize = 6,
    maxFontSize = initialFontSize,
    paddingX = 2,
    paddingY = 2,
    align = "left",
    verticalAlign = "middle",
    x = 0,
    y = 0,
  } = options;

  const boxWidth = maxWidth;
  const boxHeight = maxHeight;
  const boxTop = y + initialFontSize;
  const boxBottom = boxTop - boxHeight;
  const boxCenterY = boxTop - boxHeight / 2;

  let boxLeft = x;
  if (align === "center") {
    boxLeft = x - boxWidth / 2;
  } else if (align === "right") {
    boxLeft = x - boxWidth;
  }

  const actualPadX = Math.min(paddingX, Math.max(0, (boxWidth - 4) / 2));
  const actualPadY = Math.min(paddingY, Math.max(0, (boxHeight - 4) / 2));
  const availWidth = Math.max(1, boxWidth - actualPadX * 2);
  const availHeight = Math.max(1, boxHeight - actualPadY * 2);

  // Auto font sizing: start at initialFontSize (capped at maxFontSize)
  let currentSize = Math.min(initialFontSize, maxFontSize);
  let bestLines = [text || ""];
  let bestLineHeight = options.lineHeight
    ? Math.round((options.lineHeight / initialFontSize) * currentSize * 10) / 10
    : Math.round(currentSize * 1.25 * 10) / 10;
  let bestSize = currentSize;
  let fits = false;

  while (currentSize >= minFontSize) {
    const lh = options.lineHeight
      ? Math.round((options.lineHeight / initialFontSize) * currentSize * 10) / 10
      : Math.round(currentSize * 1.25 * 10) / 10;

    const wrapped = wrapText(text || "", availWidth, currentSize, font);
    const totHeight =
      wrapped.length > 1 ? (wrapped.length - 1) * lh + currentSize : currentSize;
    const maxLineW = Math.max(
      0,
      ...wrapped.map((l) => font.widthOfTextAtSize(l, currentSize))
    );

    if (totHeight <= availHeight + 0.05 && maxLineW <= availWidth + 0.05) {
      bestLines = wrapped;
      bestSize = currentSize;
      bestLineHeight = lh;
      fits = true;
      break;
    }

    bestLines = wrapped;
    bestSize = currentSize;
    bestLineHeight = lh;
    currentSize = Math.round((currentSize - 0.5) * 10) / 10;
  }

  const isOverflow = !fits;
  const N = bestLines.length;
  let firstLineBaseline = boxCenterY;

  if (verticalAlign === "middle") {
    // Mathematically centers the multi-line block within the box:
    // top edge distance = bottom edge distance
    firstLineBaseline =
      boxCenterY + ((N - 1) * bestLineHeight) / 2 - 0.3 * bestSize;
  } else if (verticalAlign === "top") {
    firstLineBaseline = boxTop - actualPadY - 0.8 * bestSize;
  } else if (verticalAlign === "bottom") {
    firstLineBaseline =
      boxBottom + actualPadY + (N - 1) * bestLineHeight + 0.2 * bestSize;
  }

  const renderableLines: RenderablePdfLine[] = [];
  const lineBaselines: number[] = [];
  const lineXPositions: number[] = [];
  let maxLineWidth = 0;

  for (let i = 0; i < N; i++) {
    const lineStr = bestLines[i];
    const lineY = firstLineBaseline - i * bestLineHeight;
    const lineW = font.widthOfTextAtSize(lineStr, bestSize);
    if (lineW > maxLineWidth) maxLineWidth = lineW;

    let lineX = boxLeft + actualPadX;
    if (align === "center") {
      lineX = boxLeft + boxWidth / 2 - lineW / 2;
    } else if (align === "right") {
      lineX = boxLeft + boxWidth - actualPadX - lineW;
    }

    const lineTop = lineY + 0.8 * bestSize;
    const lineBottom = lineY - 0.2 * bestSize;
    // Boundary check: line must be inside the output area
    const inBox =
      lineTop <= boxTop + 0.5 &&
      lineBottom >= boxBottom - 0.5 &&
      lineX >= boxLeft - 0.5 &&
      lineX + lineW <= boxLeft + boxWidth + 0.5;

    lineBaselines.push(lineY);
    lineXPositions.push(lineX);
    renderableLines.push({ text: lineStr, x: lineX, y: lineY, fits: inBox });
  }

  const totalHeight =
    N > 1 ? (N - 1) * bestLineHeight + bestSize : bestSize;

  return {
    lines: bestLines,
    fontSize: bestSize,
    lineHeight: bestLineHeight,
    totalHeight,
    maxLineWidth,
    isOverflow,
    paddingX: actualPadX,
    paddingY: actualPadY,
    boxTop,
    boxBottom,
    boxLeft,
    boxWidth,
    boxHeight,
    lineBaselines,
    lineXPositions,
    renderableLines,
    warning: isOverflow
      ? "출력 영역 초과: 최소 글자 크기 기준 영역을 벗어납니다."
      : undefined,
  };
}
