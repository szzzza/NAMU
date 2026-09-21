import { PDFPage, PDFFont, rgb } from "pdf-lib";
import { PdfFieldMapping } from "../types/pdfMapping";
import { wrapText } from "./pdfTextLayout";
import { calculateAutoTextLayout } from "./pdfTextAutoLayout";
import { resolvePdfMappingValue } from "./pdfMappingValueResolver";

export type RenderPdfStats = {
  renderedCount: number;
  skippedKeys: string[];
  invalidPages: string[];
};

export const renderPdfMappings = (
  pages: PDFPage[],
  mappings: PdfFieldMapping[],
  fieldValues: Record<string, any>,
  customFont: PDFFont
): RenderPdfStats => {
  const stats: RenderPdfStats = {
    renderedCount: 0,
    skippedKeys: [],
    invalidPages: []
  };

  const drawCenteredText = (page: PDFPage, text: string, x: number, y: number, size: number) => {
    try {
      const textWidth = customFont.widthOfTextAtSize(text, size);
      page.drawText(text, { x: x - textWidth / 2, y, font: customFont, size, color: rgb(0, 0, 0) });
    } catch (e) {
      page.drawText(text, { x, y, font: customFont, size, color: rgb(0, 0, 0) });
    }
  };

  const drawAlignedLine = (page: PDFPage, text: string, x: number, y: number, size: number, align?: string) => {
    try {
      let drawX = x;
      if (align === "center") {
        const textWidth = customFont.widthOfTextAtSize(text, size);
        drawX = x - textWidth / 2;
      } else if (align === "right") {
        const textWidth = customFont.widthOfTextAtSize(text, size);
        drawX = x - textWidth;
      }
      page.drawText(text, { x: drawX, y, font: customFont, size, color: rgb(0, 0, 0) });
    } catch (e) {
      page.drawText(text, { x, y, font: customFont, size, color: rgb(0, 0, 0) });
    }
  };

  for (const mapping of mappings) {
    if (!mapping.enabled) continue;

    const value = resolvePdfMappingValue(mapping, fieldValues);
    if (value === undefined || value === null || value === "") {
      stats.skippedKeys.push(mapping.fieldKey);
      continue;
    }

    const page = pages[mapping.pageIndex];
    if (!page) {
      stats.invalidPages.push(mapping.fieldKey);
      continue;
    }

    const size = mapping.fontSize;
    const defaultDrawOpts = { font: customFont, size, color: rgb(0, 0, 0) };

    if (mapping.type === "text-array" && Array.isArray(value)) {
      const isAutoWrap = mapping.autoWrap === true && mapping.maxWidth !== undefined && mapping.maxWidth > 0;
      if (isAutoWrap && mapping.maxHeight !== undefined && mapping.maxHeight > 0) {
        const combined = value
          .filter((item: any) => item !== undefined && item !== null)
          .map((item: any) => String(item))
          .join("\n");
        const layout = calculateAutoTextLayout(combined, mapping, customFont);
        for (const placement of layout.linePlacements) {
          if (!placement.isWithinBox) continue;
          page.drawText(placement.text, {
            x: placement.x,
            y: placement.y,
            size: layout.fontSize,
            font: customFont,
            color: rgb(0, 0, 0),
          });
        }
        stats.renderedCount++;
      } else if (isAutoWrap) {
        const lineHeight = mapping.lineHeight || 14;
        const allWrappedLines: string[] = [];
        value.forEach((item: any) => {
          if (item === undefined || item === null) return;
          const wrapped = wrapText(String(item), mapping.maxWidth, size, customFont);
          allWrappedLines.push(...wrapped);
        });

        let startY = mapping.y;
        if (mapping.verticalAlign === "middle") {
          const validLines = allWrappedLines.filter(l => l !== "").length;
          startY = mapping.y + ((validLines - 1) * lineHeight) / 2;
        }

        allWrappedLines.forEach((line: string, idx: number) => {
          const currentY = startY - (idx * lineHeight);
          drawAlignedLine(page, line, mapping.x, currentY, size, mapping.align);
        });
        stats.renderedCount++;
      } else {
        const lineHeight = mapping.lineHeight || 14;
        let startY = mapping.y;
        if (mapping.verticalAlign === "middle") {
          const validLines = value.filter(l => l !== undefined && l !== null && l !== "").length;
          startY = mapping.y + ((validLines - 1) * lineHeight) / 2;
        }
        value.forEach((line: string, idx: number) => {
          if (!line) return;
          const currentY = startY - (idx * lineHeight);
          if (mapping.align === "center") {
            drawCenteredText(page, line, mapping.x, currentY, size);
          } else {
            page.drawText(line, { x: mapping.x, y: currentY, ...defaultDrawOpts });
          }
        });
        stats.renderedCount++;
      }
    } else if (mapping.type === "table" && Array.isArray(value)) {
      const rowSpacing = mapping.rowSpacing || 24;
      let currentY = mapping.y;

      value.forEach((row: any) => {
        let maxLinesInRow = 1;

        mapping.tableColumns?.forEach(col => {
          const cellValue = row[col.key];
          if (!cellValue) return;

          let lines: string[] = [String(cellValue)];

          if (col.maxWidthChars) {
            const words = String(cellValue).split(" ");
            let currentLine = "";
            const finalLines: string[] = [];
            for (const word of words) {
              if (currentLine === "") {
                currentLine = word;
              } else if (currentLine.length + 1 + word.length <= col.maxWidthChars) {
                currentLine += " " + word;
              } else {
                finalLines.push(currentLine);
                currentLine = word;
              }
            }
            if (currentLine) finalLines.push(currentLine);

            lines = [];
            for (const line of finalLines) {
              if (line.length > col.maxWidthChars) {
                for (let i = 0; i < line.length; i += col.maxWidthChars) {
                  lines.push(line.substring(i, i + col.maxWidthChars));
                }
              } else {
                lines.push(line);
              }
            }
          }

          if (lines.length > maxLinesInRow) {
            maxLinesInRow = lines.length;
          }

          const colLineHeight = col.lineHeight || 18;
          lines.forEach((line, lineIdx) => {
            const y = currentY - (lineIdx * colLineHeight);
            if (col.align === "center") {
               drawCenteredText(page, line, col.x, y, size);
            } else {
               page.drawText(line, { x: col.x, y, ...defaultDrawOpts });
            }
          });
        });

        currentY -= (18 * (maxLinesInRow - 1)) + rowSpacing;
      });
      stats.renderedCount++;
    } else if (mapping.type === "erase") {
      if (value && mapping.eraseRect) {
        page.drawRectangle({ x: mapping.x, y: mapping.y, width: mapping.eraseRect.width, height: mapping.eraseRect.height, color: rgb(1, 1, 1) });
        stats.renderedCount++;
      }
    } else if (mapping.type === "check") {
      if (value) {
        const checkStyle = mapping.checkStyle || "check";
        const checkSize = mapping.fontSize || 10;
        if (checkStyle === "circle") {
          page.drawCircle({
            x: mapping.x + checkSize / 2,
            y: mapping.y + checkSize / 2,
            size: checkSize / 2,
            borderWidth: 1.5,
            borderColor: rgb(0, 0, 0),
          });
        } else if (checkStyle === "cross") {
          page.drawLine({
            start: { x: mapping.x, y: mapping.y },
            end: { x: mapping.x + checkSize, y: mapping.y + checkSize },
            thickness: 1.5,
            color: rgb(0, 0, 0),
          });
          page.drawLine({
            start: { x: mapping.x, y: mapping.y + checkSize },
            end: { x: mapping.x + checkSize, y: mapping.y },
            thickness: 1.5,
            color: rgb(0, 0, 0),
          });
        } else if (checkStyle === "box") {
          page.drawRectangle({
            x: mapping.x,
            y: mapping.y,
            width: checkSize,
            height: checkSize,
            color: rgb(0, 0, 0),
          });
        } else {
          // Standard check (v)
          const scale = checkSize / 10;
          page.drawLine({
            start: { x: mapping.x, y: mapping.y + 4 * scale },
            end: { x: mapping.x + 3 * scale, y: mapping.y + 1 * scale },
            thickness: 1.5,
            color: rgb(0, 0, 0),
          });
          page.drawLine({
            start: { x: mapping.x + 3 * scale, y: mapping.y + 1 * scale },
            end: { x: mapping.x + 8 * scale, y: mapping.y + 8 * scale },
            thickness: 1.5,
            color: rgb(0, 0, 0),
          });
        }
        stats.renderedCount++;
      }
    } else if (mapping.type === "numbered-list" && Array.isArray(value)) {
      const circleNumbers = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩'];
      const lineHeight = mapping.lineHeight || 16;
      const maxWidth = mapping.maxWidth || 450;
      const indentWidth = mapping.indentWidth || (customFont.widthOfTextAtSize(' ', size) * 5.5);
      let currentY = mapping.y;
      const startX = mapping.x;

      value.forEach((item, i) => {
        if (!item) return;
        const label = `${circleNumbers[i] || `${i + 1}.`} `;
        const itemParagraphs = item.split('\n');

        itemParagraphs.forEach((paragraph, pIdx) => {
          const words = paragraph.split(' ');
          let isFirstLineOfParagraph = true;
          let currentLine = (pIdx === 0) ? label : '';
          
          for (let wIdx = 0; wIdx < words.length; wIdx++) {
            const word = words[wIdx];
            if (word === '' && wIdx > 0 && wIdx < words.length - 1) continue;
            
            const isStartOfLine = (currentLine === label || currentLine === '');
            const testLine = currentLine + (isStartOfLine ? '' : ' ') + word;
            
            const isItemFirstLine = (pIdx === 0 && isFirstLineOfParagraph);
            const currentDrawX = isItemFirstLine ? startX : startX + indentWidth;
            const currentMaxWidth = isItemFirstLine ? maxWidth : maxWidth - indentWidth;
            
            const width = customFont.widthOfTextAtSize(testLine, size);
            
            if (width > currentMaxWidth && !isStartOfLine) {
              page.drawText(currentLine, { x: currentDrawX, y: currentY, ...defaultDrawOpts });
              currentY -= lineHeight;
              currentLine = word;
              isFirstLineOfParagraph = false;
            } else {
              currentLine = testLine;
            }
          }
          
          if (currentLine) {
            const isItemFirstLine = (pIdx === 0 && isFirstLineOfParagraph);
            const currentDrawX = isItemFirstLine ? startX : startX + indentWidth;
            page.drawText(currentLine, { x: currentDrawX, y: currentY, ...defaultDrawOpts });
            currentY -= lineHeight;
          }
        });
      });
      stats.renderedCount++;
    } else if (mapping.type === "text" || !mapping.type) {
      if (typeof value === "string" || typeof value === "number") {
        const isAutoWrap = mapping.autoWrap === true && mapping.maxWidth !== undefined && mapping.maxWidth > 0;
        if (isAutoWrap && mapping.maxHeight !== undefined && mapping.maxHeight > 0) {
          const layout = calculateAutoTextLayout(String(value), mapping, customFont);
          for (const placement of layout.linePlacements) {
            // Guard: do not print outside bounding box
            if (!placement.isWithinBox) continue;
            page.drawText(placement.text, {
              x: placement.x,
              y: placement.y,
              size: layout.fontSize,
              font: customFont,
              color: rgb(0, 0, 0),
            });
          }
          stats.renderedCount++;
        } else if (isAutoWrap) {
          const lines = wrapText(String(value), mapping.maxWidth, size, customFont);
          const lineHeight = mapping.lineHeight || 14;
          lines.forEach((line, idx) => {
            const currentY = mapping.y - (idx * lineHeight);
            drawAlignedLine(page, line, mapping.x, currentY, size, mapping.align);
          });
          stats.renderedCount++;
        } else {
          let actualY = mapping.y;
          let textOpts: any = { x: mapping.x, y: actualY, ...defaultDrawOpts };
          
          if (mapping.maxWidth) {
            textOpts.maxWidth = mapping.maxWidth;
            if (mapping.lineHeight) {
              textOpts.lineHeight = mapping.lineHeight;
            }
            if (mapping.wrapOffsetY) {
               const textWidth = customFont.widthOfTextAtSize(String(value), size);
               if (textWidth > mapping.maxWidth) {
                 actualY += mapping.wrapOffsetY;
                 textOpts.y = actualY;
               }
            }
          }

          if (mapping.align === "center") {
            drawCenteredText(page, String(value), mapping.x, actualY, size);
          } else {
            page.drawText(String(value), textOpts);
          }
          stats.renderedCount++;
        }
      }
    }
  }

  return stats;
};
