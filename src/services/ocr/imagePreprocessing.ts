/**
 * Image preprocessing service for OCR.
 * Handles EXIF, scaling, grayscale, contrast/brightness adjustments, and cropping.
 */

import { getPassportOcrRegion } from "../../config/passportOcrRegionRegistry";

export interface PreprocessResult {
  originalUrl: string;
  preprocessedBlob: Blob;
  preprocessedUrl: string;
  croppedMrzBlob?: Blob;
  croppedMrzUrl?: string;
}

/**
 * Loads a File into an HTMLImageElement
 */
export function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (!url.startsWith("blob:") && !url.startsWith("data:")) {
      img.crossOrigin = "anonymous";
    }
    img.onload = () => resolve(img);
    img.onerror = (err) => reject(new Error("이미지를 로드하는 동안 오류가 발생했습니다."));
    img.src = url;
  });
}

/**
 * Preprocess image for OCR using Canvas API
 */
export async function preprocessImage(
  file: File,
  options: { isPassport: boolean }
): Promise<PreprocessResult> {
  const originalUrl = URL.createObjectURL(file);
  
  try {
    const img = await loadImage(originalUrl);
    
    // 1. Calculate new dimensions (downscale large images to max width 1600px for speed while maintaining readability)
    let width = img.naturalWidth || img.width;
    let height = img.naturalHeight || img.height;
    const MAX_WIDTH = 1600;
    
    if (width > MAX_WIDTH) {
      height = Math.round((height * MAX_WIDTH) / width);
      width = MAX_WIDTH;
    }
    
    // 2. Create Canvas and draw image
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Canvas context를 생성할 수 없습니다.");
    }
    
    // Draw original image (modern browsers handle EXIF orientation automatically for Image elements)
    ctx.drawImage(img, 0, 0, width, height);
    
    // 3. Apply Grayscale and Contrast enhancement
    const imageData = ctx.getImageData(0, 0, width, height);
    const data = imageData.data;
    
    // Contrast factor (e.g. 1.2 or 1.5 to make text pop)
    const contrast = 1.3; 
    const factor = (259 * (contrast + 255)) / (255 * (259 - contrast));
    
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      
      // Grayscale conversion (ITU-R BT.709)
      const gray = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      
      // Contrast adjustment
      let adjusted = factor * (gray - 128) + 128;
      
      // Clamp to 0-255
      if (adjusted < 0) adjusted = 0;
      if (adjusted > 255) adjusted = 255;
      
      data[i] = adjusted;     // R
      data[i + 1] = adjusted; // G
      data[i + 2] = adjusted; // B
      // alpha (data[i+3]) remains the same
    }
    ctx.putImageData(imageData, 0, 0);
    
    // Get preprocessed blob
    const preprocessedBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error("전처리 이미지 Blob 생성을 실패했습니다."));
      }, "image/jpeg", 0.9);
    });
    const preprocessedUrl = URL.createObjectURL(preprocessedBlob);
    
    // 4. Crop bottom 30% for Passport MRZ if required
    let croppedMrzBlob: Blob | undefined;
    let croppedMrzUrl: string | undefined;
    
    if (options.isPassport) {
      let mrzRegion = { x: 0.0, y: 0.65, width: 1.0, height: 0.35 };
      try {
        mrzRegion = getPassportOcrRegion("mrz");
      } catch (err) {
        console.error("Failed to load mrz region from registry, using legacy fallback:", err);
      }
      const cropHeight = Math.round(height * mrzRegion.height);
      const cropY = height - cropHeight;
      
      const mrzCanvas = document.createElement("canvas");
      mrzCanvas.width = width;
      mrzCanvas.height = cropHeight;
      const mrzCtx = mrzCanvas.getContext("2d");
      
      if (mrzCtx) {
        mrzCtx.drawImage(
          canvas,
          0, cropY, width, cropHeight, // source rectangle
          0, 0, width, cropHeight       // destination rectangle
        );
        
        croppedMrzBlob = await new Promise<Blob>((resolve, reject) => {
          mrzCanvas.toBlob((blob) => {
            if (blob) resolve(blob);
            else reject(new Error("MRZ 크롭 이미지 Blob 생성을 실패했습니다."));
          }, "image/jpeg", 0.9);
        });
        croppedMrzUrl = URL.createObjectURL(croppedMrzBlob);
      }
    }
    
    return {
      originalUrl,
      preprocessedBlob,
      preprocessedUrl,
      croppedMrzBlob,
      croppedMrzUrl,
    };
  } catch (err) {
    URL.revokeObjectURL(originalUrl);
    throw err;
  }
}


export interface ChnRecoveryCropResult {
  labelAndDateUrl: string;
  labelAndDateBlob: Blob;
  narrowRowUrl: string;
  narrowRowBlob: Blob;
  expandedUrl: string;
  expandedBlob: Blob;
  redChannelLabelAndDateUrl: string;
  redChannelLabelAndDateBlob: Blob;
  redChannelNarrowRowUrl: string;
  redChannelNarrowRowBlob: Blob;
}

export async function createChnRecoveryCrops(file: File): Promise<ChnRecoveryCropResult> {
  const originalUrl = URL.createObjectURL(file);
  try {
    const img = await loadImage(originalUrl);
    
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (width <= height) {
       throw new Error("Portrait image not supported for this CHN recovery path.");
    }
    
    const UPSCALE = 3.5;
    
    let labelAndDateRect = { x: 0.54, y: 0.34, width: 0.43, height: 0.23 };
    let narrowRowRect = { x: 0.59, y: 0.42, width: 0.36, height: 0.13 };
    let expandedRect = { x: 0.48, y: 0.27, width: 0.51, height: 0.39 };

    try {
      labelAndDateRect = getPassportOcrRegion("labelAndDate");
    } catch (err) {
      console.error("Failed to load labelAndDate region, using internal fallback:", err);
    }
    try {
      narrowRowRect = getPassportOcrRegion("narrowRow");
    } catch (err) {
      console.error("Failed to load narrowRow region, using internal fallback:", err);
    }
    try {
      expandedRect = getPassportOcrRegion("expanded");
    } catch (err) {
      console.error("Failed to load expanded region, using internal fallback:", err);
    }

    const crops = [
      { id: "labelAndDate", rx: labelAndDateRect.x, ry: labelAndDateRect.y, rw: labelAndDateRect.width, rh: labelAndDateRect.height },
      { id: "narrowRow", rx: narrowRowRect.x, ry: narrowRowRect.y, rw: narrowRowRect.width, rh: narrowRowRect.height },
      { id: "expanded", rx: expandedRect.x, ry: expandedRect.y, rw: expandedRect.width, rh: expandedRect.height },
    ];
    
    const results: any = {};
    
    for (const crop of crops) {
       let x = Math.max(0, Math.floor(crop.rx * width));
       let y = Math.max(0, Math.floor(crop.ry * height));
       let w = Math.min(width - x, Math.floor(crop.rw * width));
       let h = Math.min(height - y, Math.floor(crop.rh * height));
       
       if (w <= 0 || h <= 0) continue;
       
       const cWidth = Math.floor(w * UPSCALE);
       const cHeight = Math.floor(h * UPSCALE);
       
       const c1 = document.createElement("canvas");
       c1.width = cWidth;
       c1.height = cHeight;
       const ctx1 = c1.getContext("2d");
       if (!ctx1) continue;
       ctx1.imageSmoothingEnabled = true;
       ctx1.imageSmoothingQuality = "high";
       
       ctx1.drawImage(img, x, y, w, h, 0, 0, cWidth, cHeight);
       
       const idata1 = ctx1.getImageData(0, 0, cWidth, cHeight);
       const d1 = idata1.data;
       const contrast = 1.4;
       const factor = (259 * (contrast + 255)) / (255 * (259 - contrast));
       
       for (let i = 0; i < d1.length; i += 4) {
         const r = d1[i];
         const g = d1[i+1];
         const b = d1[i+2];
         const gray = 0.2126 * r + 0.7152 * g + 0.0722 * b;
         let adjusted = factor * (gray - 128) + 128;
         if (adjusted < 0) adjusted = 0;
         if (adjusted > 255) adjusted = 255;
         d1[i] = d1[i+1] = d1[i+2] = adjusted;
       }
       ctx1.putImageData(idata1, 0, 0);
       
       const blob1 = await new Promise<Blob>((res, rej) => c1.toBlob((b) => b ? res(b) : rej(), "image/jpeg", 0.95));
       results[`${crop.id}Url`] = URL.createObjectURL(blob1);
       results[`${crop.id}Blob`] = blob1;
       
       if (crop.id !== "expanded") {
         const c2 = document.createElement("canvas");
         c2.width = cWidth;
         c2.height = cHeight;
         const ctx2 = c2.getContext("2d");
         if (!ctx2) continue;
         ctx2.imageSmoothingEnabled = true;
         ctx2.imageSmoothingQuality = "high";
         
         ctx2.drawImage(img, x, y, w, h, 0, 0, cWidth, cHeight);
         
         const idata2 = ctx2.getImageData(0, 0, cWidth, cHeight);
         const d2 = idata2.data;
         const contrast2 = 1.3;
         const factor2 = (259 * (contrast2 + 255)) / (255 * (259 - contrast2));
         
         for (let i = 0; i < d2.length; i += 4) {
           const r = d2[i];
           let adjusted = factor2 * (r - 128) + 128;
           if (adjusted < 0) adjusted = 0;
           if (adjusted > 255) adjusted = 255;
           d2[i] = d2[i+1] = d2[i+2] = adjusted;
         }
         ctx2.putImageData(idata2, 0, 0);
         
         const blob2 = await new Promise<Blob>((res, rej) => c2.toBlob((b) => b ? res(b) : rej(), "image/jpeg", 0.95));
         results[`redChannel${crop.id.charAt(0).toUpperCase() + crop.id.slice(1)}Url`] = URL.createObjectURL(blob2);
         results[`redChannel${crop.id.charAt(0).toUpperCase() + crop.id.slice(1)}Blob`] = blob2;
       }
    }
    
    return results as ChnRecoveryCropResult;
  } finally {
    URL.revokeObjectURL(originalUrl);
  }
}

export function cleanupChnRecoveryCrops(crops: ChnRecoveryCropResult) {
  if (!crops) return;
  const keys = Object.keys(crops);
  for (const k of keys) {
    if (k.endsWith("Url")) {
      URL.revokeObjectURL((crops as any)[k]);
    }
  }
}
