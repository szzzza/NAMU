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

    if (mapping.type === "text-array") {
      const arrayVal: any[] = Array.isArray(value) ? value : (typeof value === "string" && value.includes("\n") ? value.split("\n") : [value]);
      const isAutoWrap = mapping.autoWrap === true && mapping.maxWidth !== undefined && mapping.maxWidth > 0;
      if (isAutoWrap && mapping.maxHeight !== undefined && mapping.maxHeight > 0) {
        const combined = arrayVal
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
        arrayVal.forEach((item: any) => {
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
          const validLines = arrayVal.filter(l => l !== undefined && l !== null && l !== "").length;
          startY = mapping.y + ((validLines - 1) * lineHeight) / 2;
        }
        arrayVal.forEach((line: any, idx: number) => {
          if (!line) return;
          const lineStr = String(line);
          const currentY = startY - (idx * lineHeight);
          if (mapping.align === "center") {
            drawCenteredText(page, lineStr, mapping.x, currentY, size);
          } else {
            page.drawText(lineStr, { x: mapping.x, y: currentY, ...defaultDrawOpts });
          }
        });
        stats.renderedCount++;
      }
    } else if (mapping.type === "table") {
      const tableRows: any[] = Array.isArray(value) ? value : [value];
      const rowSpacing = mapping.rowSpacing || 24;
      let currentY = mapping.y;

      tableRows.forEach((row: any) => {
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
    } else if (
      mapping.type === "image" ||
      mapping.type === "IMAGE" ||
      mapping.bindingKey === "customerSignature" ||
      mapping.fieldKey === "customerSignature" ||
      mapping.bindingKey === "assigneeStamp" ||
      mapping.fieldKey === "assigneeStamp"
    ) {
      // IMAGE mapping (Electronic Signature / Customer Signature / Staff Stamp)
      const imgObj = value;
      const actualImage =
        imgObj && typeof imgObj === "object" && "width" in imgObj && "height" in imgObj
          ? imgObj
          : (imgObj?.image || null);

      if (actualImage && typeof page.drawImage === "function") {
        const boxWidth = mapping.width || mapping.imageRect?.width || mapping.maxWidth || 120;
        const boxHeight = mapping.height || mapping.imageRect?.height || mapping.maxHeight || 50;
        const imgWidth = Number(actualImage.width) || 0;
        const imgHeight = Number(actualImage.height) || 0;

        if (imgWidth > 0 && imgHeight > 0 && boxWidth > 0 && boxHeight > 0) {
          const imgRatio = imgWidth / imgHeight;
          const boxRatio = boxWidth / boxHeight;

          let drawWidth = boxWidth;
          let drawHeight = boxHeight;

          // Contain scale: preserve aspect ratio, never exceed bounding box
          if (imgRatio > boxRatio) {
            drawWidth = boxWidth;
            drawHeight = boxWidth / imgRatio;
          } else {
            drawHeight = boxHeight;
            drawWidth = boxHeight * imgRatio;
          }

          // Center alignment within the box
          const offsetX = (boxWidth - drawWidth) / 2;
          const offsetY = (boxHeight - drawHeight) / 2;

          page.drawImage(actualImage, {
            x: mapping.x + offsetX,
            y: mapping.y + offsetY,
            width: drawWidth,
            height: drawHeight,
          });
          stats.renderedCount++;
        }
      } else {
        stats.skippedKeys.push(mapping.fieldKey);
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
    } else if (mapping.type === "numbered-list") {
      const listItems: any[] = Array.isArray(value) ? value : (typeof value === "string" && value.includes("\n") ? value.split("\n") : [value]);
      const circleNumbers = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩'];
      const lineHeight = mapping.lineHeight || 16;
      const maxWidth = mapping.maxWidth || 450;
      const indentWidth = mapping.indentWidth || (customFont.widthOfTextAtSize(' ', size) * 5.5);
      let currentY = mapping.y;
      const startX = mapping.x;

      listItems.forEach((item, i) => {
        if (!item) return;
        const itemStr = String(item);
        const label = `${circleNumbers[i] || `${i + 1}.`} `;
        const itemParagraphs = itemStr.split('\n');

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
      const textVal = Array.isArray(value)
        ? value.filter((v: any) => v !== undefined && v !== null).map((v: any) => String(v)).join("\n")
        : (typeof value === "string" || typeof value === "number" ? String(value) : "");
      
      if (textVal) {
        const isAutoWrap = mapping.autoWrap === true && mapping.maxWidth !== undefined && mapping.maxWidth > 0;
        if (isAutoWrap && mapping.maxHeight !== undefined && mapping.maxHeight > 0) {
          const layout = calculateAutoTextLayout(textVal, mapping, customFont);
          for (const placement of layout.linePlacements) {
            // Guard: render valid lines within box (or index 0 fallback)
            if (!placement.isWithinBox && placement.lineIndex > 0) continue;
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
          const lines = wrapText(textVal, mapping.maxWidth, size, customFont);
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
               const textWidth = customFont.widthOfTextAtSize(textVal, size);
               if (textWidth > mapping.maxWidth) {
                 actualY += mapping.wrapOffsetY;
                 textOpts.y = actualY;
               }
            }
          }

          if (mapping.align === "center") {
            drawCenteredText(page, textVal, mapping.x, actualY, size);
          } else {
            page.drawText(textVal, textOpts);
          }
          stats.renderedCount++;
        }
      }
    }
  }

  return stats;
};
