/**
 * Helper utility to resize and compress document images on the client side
 * before sending to Gemini Vision AI for full-page OCR.
 */

export interface ResizedImageResult {
  base64: string; // Base64 string without data url prefix
  dataUrl: string; // Full data URL
  width: number;
  height: number;
  originalWidth: number;
  originalHeight: number;
  timeMs: number;
  sizeKb: number;
}

/**
 * Resizes an image (file, blob, dataUrl, or HTMLImageElement) so that its
 * longest side is at most maxDimension (default 1800px).
 * Encodes as JPEG with quality (default 0.85).
 */
export async function prepareImageForOcr(
  source: HTMLImageElement | File | Blob | string,
  maxDimension = 1800,
  quality = 0.85
): Promise<ResizedImageResult> {
  const startTime = performance.now();

  return new Promise((resolve, reject) => {
    const processImg = (img: HTMLImageElement) => {
      const origW = img.naturalWidth || img.width;
      const origH = img.naturalHeight || img.height;

      let targetW = origW;
      let targetH = origH;

      if (origW > maxDimension || origH > maxDimension) {
        if (origW >= origH) {
          targetW = maxDimension;
          targetH = Math.round((origH * maxDimension) / origW);
        } else {
          targetH = maxDimension;
          targetW = Math.round((origW * maxDimension) / origH);
        }
      }

      const canvas = document.createElement("canvas");
      canvas.width = targetW;
      canvas.height = targetH;

      const ctx = canvas.getContext("2d");
      if (!ctx) {
        reject(new Error("Failed to create canvas context for image resizing"));
        return;
      }

      // Smooth rendering
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, targetW, targetH);
      ctx.drawImage(img, 0, 0, targetW, targetH);

      const dataUrl = canvas.toDataURL("image/jpeg", quality);
      const base64 = dataUrl.replace(/^data:image\/jpeg;base64,/, "");
      const timeMs = Math.round(performance.now() - startTime);
      const sizeKb = Math.round((base64.length * 0.75) / 1024);

      resolve({
        base64,
        dataUrl,
        width: targetW,
        height: targetH,
        originalWidth: origW,
        originalHeight: origH,
        timeMs,
        sizeKb,
      });
    };

    if (source instanceof HTMLImageElement) {
      if (source.complete && (source.naturalWidth || source.width)) {
        processImg(source);
      } else {
        source.onload = () => processImg(source);
        source.onerror = (err) => reject(err);
      }
    } else if (typeof source === "string") {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => processImg(img);
      img.onerror = (err) => reject(err);
      img.src = source;
    } else if (source instanceof File || source instanceof Blob) {
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => processImg(img);
        img.onerror = (err) => reject(err);
        img.src = e.target?.result as string;
      };
      reader.onerror = (err) => reject(err);
      reader.readAsDataURL(source);
    } else {
      reject(new Error("Invalid image source provided for OCR resizing"));
    }
  });
}
