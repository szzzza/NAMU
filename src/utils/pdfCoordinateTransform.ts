/**
 * Converts screen coordinates (relative to the rendered page element) to PDF coordinates (bottom-left origin).
 */
export function screenToPdf(
  screenX: number,
  screenY: number,
  renderedPageWidth: number,
  renderedPageHeight: number,
  pdfPageWidth: number,
  pdfPageHeight: number
): { x: number; y: number } {
  if (renderedPageWidth <= 0 || renderedPageHeight <= 0) {
    return { x: pdfXClamp(pdfPageWidth, pdfXClamp(pdfPageWidth, screenX)), y: pdfYClamp(pdfPageHeight, screenY) };
  }
  let pdfX = (screenX / renderedPageWidth) * pdfPageWidth;
  let pdfY = pdfPageHeight - (screenY / renderedPageHeight) * pdfPageHeight;

  // Clamp to PDF page bounds
  pdfX = Math.max(0, Math.min(pdfPageWidth, pdfX));
  pdfY = Math.max(0, Math.min(pdfPageHeight, pdfY));

  // Keep decimal precision (round to 2 decimal places)
  return {
    x: Number(pdfX.toFixed(2)),
    y: Number(pdfY.toFixed(2)),
  };
}

/**
 * Converts PDF coordinates (bottom-left origin) to screen coordinates (relative to the rendered page element, top-left origin).
 */
export function pdfToScreen(
  pdfX: number,
  pdfY: number,
  renderedPageWidth: number,
  renderedPageHeight: number,
  pdfPageWidth: number,
  pdfPageHeight: number
): { x: number; y: number } {
  if (pdfPageWidth <= 0 || pdfPageHeight <= 0) {
    return { x: 0, y: 0 };
  }
  // Clamp input PDF coordinates to page bounds
  const clampedPdfX = Math.max(0, Math.min(pdfPageWidth, pdfX));
  const clampedPdfY = Math.max(0, Math.min(pdfPageHeight, pdfY));

  const screenX = (clampedPdfX / pdfPageWidth) * renderedPageWidth;
  const screenY = ((pdfPageHeight - clampedPdfY) / pdfPageHeight) * renderedPageHeight;

  return {
    x: screenX,
    y: screenY,
  };
}

function pdfXClamp(limit: number, val: number): number {
  return Math.max(0, Math.min(limit, val));
}

function pdfYClamp(limit: number, val: number): number {
  return Math.max(0, Math.min(limit, val));
}
