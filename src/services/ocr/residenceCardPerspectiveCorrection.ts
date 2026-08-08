// src/services/ocr/residenceCardPerspectiveCorrection.ts
import { loadOpenCv } from './opencvLoader';

export interface Point {
  x: number;
  y: number;
}

export interface PerspectiveCorrectionResult {
  status: 'corrected' | 'uncertain' | 'not_found' | 'failed';
  confidence: number;
  sourceDimensions: { width: number; height: number };
  corners?: Point[];
  rectifiedDimensions?: { width: number; height: number };
  rectifiedBlob?: Blob;
  reason?: string;
}

function loadImageFromBlob(blob: Blob): Promise<any> {
  return new Promise((resolve, reject) => {
    const img = new (globalThis as any).Image();
    let url = '';
    
    if (typeof (globalThis as any).URL?.createObjectURL === 'function') {
       try { url = (globalThis as any).URL.createObjectURL(blob); } catch(e) {}
    }
    
    img.onload = () => {
      if (url) (globalThis as any).URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (e: any) => {
      if (url) (globalThis as any).URL.revokeObjectURL(url);
      reject(new Error("Failed to load image from blob"));
    };
    
    if ((blob as any)._testUrl) {
      img.src = (blob as any)._testUrl;
    } else if (url) {
      img.src = url;
    } else {
      reject(new Error("Cannot load blob without URL.createObjectURL"));
    }
  });
}

function orderCorners(pts: Point[]): Point[] {
  const cx = pts.reduce((sum, p) => sum + p.x, 0) / 4;
  const cy = pts.reduce((sum, p) => sum + p.y, 0) / 4;
  
  // Sort clockwise starting from top-left: top-left (~-135 deg), top-right (~-45 deg), bottom-right (~45 deg), bottom-left (~135 deg)
  return [...pts].sort((a, b) => {
    const angleA = Math.atan2(a.y - cy, a.x - cx);
    const angleB = Math.atan2(b.y - cy, b.x - cx);
    return angleA - angleB;
  });
}

function createCanvas(width: number, height: number): any {
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    return c;
  }
  if (typeof (globalThis as any).createTestCanvas === 'function') {
    return (globalThis as any).createTestCanvas(width, height);
  }
  throw new Error("No canvas implementation available");
}

export async function correctResidenceCardPerspective(
  imageBlob: Blob
): Promise<PerspectiveCorrectionResult> {
  let cv: any;
  try {
    cv = await loadOpenCv();
  } catch (err) {
    return {
      status: 'failed',
      confidence: 0,
      sourceDimensions: { width: 0, height: 0 },
      reason: String(err),
    };
  }

  const mats: any[] = [];
  let srcMat: any = null;
  let dstMat: any = null;
  let processedMat: any = null;
  
  const cleanup = () => {
    try {
      if (srcMat && !srcMat.isDeleted()) srcMat.delete();
      if (dstMat && !dstMat.isDeleted()) dstMat.delete();
      if (processedMat && !processedMat.isDeleted()) processedMat.delete();
      for (const m of mats) {
        if (m && !m.isDeleted()) m.delete();
      }
    } catch (e) {
      // Ignore cleanup errors
    }
  };

  try {
    const img = await loadImageFromBlob(imageBlob);
    const sourceWidth = img.naturalWidth || img.width;
    const sourceHeight = img.naturalHeight || img.height;
    
    if (!sourceWidth || !sourceHeight) {
      throw new Error("Invalid image dimensions");
    }
    
    const canvas = createCanvas(sourceWidth, sourceHeight);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error("Failed to get 2d context");
    ctx.drawImage(img, 0, 0, sourceWidth, sourceHeight);
    
    const imageData = ctx.getImageData(0, 0, sourceWidth, sourceHeight);
    srcMat = new cv.Mat(sourceHeight, sourceWidth, cv.CV_8UC4);
    srcMat.data.set(imageData.data);

    const MAX_DIM = 800;
    let scale = 1;
    if (sourceWidth > MAX_DIM || sourceHeight > MAX_DIM) {
      scale = Math.min(MAX_DIM / sourceWidth, MAX_DIM / sourceHeight);
    }
    
    processedMat = new cv.Mat();
    mats.push(processedMat);
    const dsize = new cv.Size(Math.round(sourceWidth * scale), Math.round(sourceHeight * scale));
    cv.resize(srcMat, processedMat, dsize, 0, 0, cv.INTER_AREA);

    const grayMat = new cv.Mat();
    mats.push(grayMat);
    cv.cvtColor(processedMat, grayMat, cv.COLOR_RGBA2GRAY, 0);

    const blurredMat = new cv.Mat();
    mats.push(blurredMat);
    cv.GaussianBlur(grayMat, blurredMat, new cv.Size(5, 5), 0, 0, cv.BORDER_DEFAULT);

    const edgesMat = new cv.Mat();
    mats.push(edgesMat);
    cv.Canny(blurredMat, edgesMat, 50, 150, 3, false);

    const W = processedMat.cols;
    const H = processedMat.rows;
    const data = processedMat.data;

    // Foreground / color-contrast masking against the background
    // Estimate background color from the 4 corners of processedMat
    const cornersIdx = [
      0,
      (W - 1) * 4,
      ((H - 1) * W) * 4,
      ((H - 1) * W + W - 1) * 4
    ];
    let sumR = 0, sumG = 0, sumB = 0, count = 0;
    for (const idx of cornersIdx) {
      if (idx < data.length) {
        sumR += data[idx];
        sumG += data[idx + 1];
        sumB += data[idx + 2];
        count++;
      }
    }
    const bgR = count > 0 ? Math.round(sumR / count) : 128;
    const bgG = count > 0 ? Math.round(sumG / count) : 128;
    const bgB = count > 0 ? Math.round(sumB / count) : 128;

    const rgbMat = new cv.Mat();
    mats.push(rgbMat);
    cv.cvtColor(processedMat, rgbMat, cv.COLOR_RGBA2RGB);

    const bgMat = new cv.Mat(H, W, cv.CV_8UC3, new cv.Scalar(bgR, bgG, bgB));
    mats.push(bgMat);

    const diffMat = new cv.Mat();
    mats.push(diffMat);
    cv.absdiff(rgbMat, bgMat, diffMat);

    const diffGrayMat = new cv.Mat();
    mats.push(diffGrayMat);
    cv.cvtColor(diffMat, diffGrayMat, cv.COLOR_RGB2GRAY);

    const fgMask = new cv.Mat();
    mats.push(fgMask);
    cv.threshold(diffGrayMat, fgMask, 20, 255, cv.THRESH_BINARY);

    // Combine: existing edge detection & foreground/color-contrast masking
    const combinedMat = new cv.Mat();
    mats.push(combinedMat);
    cv.bitwise_and(edgesMat, fgMask, combinedMat);

    // Apply morphological closing to connect broken card edges
    const closedMat = new cv.Mat();
    mats.push(closedMat);
    const kernel = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(5, 5));
    mats.push(kernel);
    cv.morphologyEx(combinedMat, closedMat, cv.MORPH_CLOSE, kernel);

    const contours = new cv.MatVector();
    mats.push(contours);
    const hierarchy = new cv.Mat();
    mats.push(hierarchy);
    // Retrieve all contours (including internal card candidates inside screenshot frames)
    cv.findContours(closedMat, contours, hierarchy, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE);

    let bestPoly: any = null;
    let bestCorners: Point[] = [];
    let bestIsLandscape = true;
    let bestWidth = 0;
    let bestHeight = 0;
    let bestRatio = 0;
    let bestScore = -1;
    const processedArea = W * H;

    for (let i = 0; i < contours.size(); ++i) {
      const cnt = contours.get(i);
      mats.push(cnt);
      const area = cv.contourArea(cnt, false);
      
      // Must occupy a meaningful portion of the image (at least 10% and at most 95%)
      if (area < processedArea * 0.10 || area > processedArea * 0.95) continue;
      
      // Reject contours that touch the outer image border, including screenshot frames
      const rect = cv.boundingRect(cnt);
      const margin = 4; // Margin in pixels on resized scale
      if (rect.x <= margin || rect.y <= margin || 
          rect.x + rect.width >= W - margin || 
          rect.y + rect.height >= H - margin) {
        continue;
      }

      const perimeter = cv.arcLength(cnt, true);
      const approx = new cv.Mat();
      mats.push(approx);
      
      cv.approxPolyDP(cnt, approx, 0.02 * perimeter, true);
      
      if (approx.rows === 4 && cv.isContourConvex(approx)) {
        const corners: Point[] = [];
        for (let j = 0; j < 4; j++) {
          corners.push({
            x: approx.data32S[j * 2] / scale,
            y: approx.data32S[j * 2 + 1] / scale
          });
        }

        // Check if corners are nearly collinear (Quality Gate requirement)
        const polygonAreaOriginal = Math.abs(cv.contourArea(approx, false)) / (scale * scale);
        let nearlyCollinear = false;
        for (let j = 0; j < 4; j++) {
          const p1 = corners[j];
          const p2 = corners[(j + 1) % 4];
          const p3 = corners[(j + 2) % 4];
          const triArea = Math.abs(p1.x * (p2.y - p3.y) + p2.x * (p3.y - p1.y) + p3.x * (p1.y - p2.y)) / 2;
          if (triArea < polygonAreaOriginal * 0.05) {
            nearlyCollinear = true;
            break;
          }
        }
        if (nearlyCollinear) continue;

        // Order corners consistently
        const ordered = orderCorners(corners);
        const tl = ordered[0];
        const tr = ordered[1];
        const br = ordered[2];
        const bl = ordered[3];

        const calculateDistance = (p1: Point, p2: Point) => Math.hypot(p1.x - p2.x, p1.y - p2.y);
        const topWidth = calculateDistance(tl, tr);
        const bottomWidth = calculateDistance(bl, br);
        const leftHeight = calculateDistance(tl, bl);
        const rightHeight = calculateDistance(tr, br);
        
        const width = Math.max(topWidth, bottomWidth);
        const height = Math.max(leftHeight, rightHeight);
        
        const isLandscape = width >= height;
        const currentRatio = isLandscape ? width / height : height / width;

        // Plausible ratio check
        if (currentRatio < 1.3 || currentRatio > 1.9) continue;

        // Scoring prefers candidates with corrected aspect ratio close to 1.586
        const ratioDiff = Math.abs(currentRatio - 1.586);
        const areaRatio = area / processedArea;
        const score = areaRatio / (1.0 + 15.0 * ratioDiff);

        if (score > bestScore) {
          bestScore = score;
          bestPoly = approx;
          bestCorners = ordered;
          bestIsLandscape = isLandscape;
          bestWidth = width;
          bestHeight = height;
          bestRatio = currentRatio;
        }
      }
    }

    if (!bestPoly) {
      cleanup();
      return {
        status: 'not_found',
        confidence: 0,
        sourceDimensions: { width: sourceWidth, height: sourceHeight },
        reason: 'No valid card contour found',
      };
    }

    const targetRatio = 1.586;
    const maxSourceDim = Math.max(sourceWidth, sourceHeight);
    let targetWidth = bestIsLandscape ? bestWidth : bestHeight;
    let targetHeight = targetWidth / targetRatio;
    
    if (targetWidth > maxSourceDim * 2) {
       targetWidth = maxSourceDim * 2;
       targetHeight = targetWidth / targetRatio;
    }
    
    targetWidth = Math.round(targetWidth);
    targetHeight = Math.round(targetHeight);

    const tl = bestCorners[0];
    const tr = bestCorners[1];
    const br = bestCorners[2];
    const bl = bestCorners[3];

    let srcPts: any;
    if (bestIsLandscape) {
       srcPts = cv.matFromArray(4, 1, cv.CV_32FC2, [
          tl.x, tl.y,
          tr.x, tr.y,
          br.x, br.y,
          bl.x, bl.y
       ]);
    } else {
       srcPts = cv.matFromArray(4, 1, cv.CV_32FC2, [
          bl.x, bl.y,
          tl.x, tl.y,
          tr.x, tr.y,
          br.x, br.y
       ]);
    }
    mats.push(srcPts);
    
    const dstPts = cv.matFromArray(4, 1, cv.CV_32FC2, [
      0, 0,
      targetWidth, 0,
      targetWidth, targetHeight,
      0, targetHeight
    ]);
    mats.push(dstPts);

    const transformMat = cv.getPerspectiveTransform(srcPts, dstPts);
    mats.push(transformMat);

    dstMat = new cv.Mat();
    cv.warpPerspective(srcMat, dstMat, transformMat, new cv.Size(targetWidth, targetHeight));

    const resultCanvas = createCanvas(targetWidth, targetHeight);
    const resCtx = resultCanvas.getContext('2d');
    
    const imgData = resCtx.createImageData(targetWidth, targetHeight);
    imgData.data.set(dstMat.data);
    resCtx.putImageData(imgData, 0, 0);

    const rectifiedBlob = await new Promise<Blob>((resolve, reject) => {
      if (resultCanvas.toBlob) {
        resultCanvas.toBlob((blob: Blob | null) => {
          if (blob) resolve(blob);
          else reject(new Error('Canvas toBlob failed'));
        }, 'image/png');
      } else if (resultCanvas.toBuffer) {
         const buffer = resultCanvas.toBuffer('image/png');
         const blob = new Blob([buffer], { type: 'image/png' });
         resolve(blob);
      } else {
         reject(new Error("toBlob not supported"));
      }
    });

    cleanup();

    return {
      status: 'corrected',
      confidence: 0.9,
      sourceDimensions: { width: sourceWidth, height: sourceHeight },
      corners: bestCorners,
      rectifiedDimensions: { width: targetWidth, height: targetHeight },
      rectifiedBlob,
    };

  } catch (err: any) {
    cleanup();
    return {
      status: 'failed',
      confidence: 0,
      sourceDimensions: { width: 0, height: 0 },
      reason: err?.message || 'Exception during perspective correction',
    };
  }
}


export async function normalizeResidenceCardDimensions(blob: Blob, side: "front" | "back"): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      let targetW = 1200;
      let targetH = 756;
      if (side === "back" && img.height > img.width) {
        targetW = 756;
        targetH = 1200;
      } 
      const canvas = document.createElement("canvas");
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext("2d");
      if (!ctx) return reject(new Error("No 2d context"));
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, targetW, targetH);
      
      // We want to preserve orientation, but force exact dimensions, so we draw across the entire canvas
      ctx.drawImage(img, 0, 0, targetW, targetH);
      
      canvas.toBlob((b) => {
        if (b) resolve(b);
        else reject(new Error("toBlob failed"));
      }, "image/png", 1.0);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Failed to load image for normalization"));
    };
    img.src = url;
  });
}

export async function applyManualPerspectiveCorrection(
  imageBlob: Blob,
  corners: Point[]
): Promise<{ status: 'corrected' | 'failed'; rectifiedBlob?: Blob; reason?: string }> {
  let cv: any;
  try {
    cv = await loadOpenCv();
  } catch (err) {
    return {
      status: 'failed',
      reason: String(err),
    };
  }

  const mats: any[] = [];
  let srcMat: any = null;
  let dstMat: any = null;
  
  const cleanup = () => {
    try {
      if (srcMat && !srcMat.isDeleted()) srcMat.delete();
      if (dstMat && !dstMat.isDeleted()) dstMat.delete();
      for (const m of mats) {
        if (m && !m.isDeleted()) m.delete();
      }
    } catch (e) {
      // Ignore cleanup errors
    }
  };

  try {
    const img = await loadImageFromBlob(imageBlob);
    const sourceWidth = img.naturalWidth || img.width;
    const sourceHeight = img.naturalHeight || img.height;
    
    if (!sourceWidth || !sourceHeight) {
      throw new Error("Invalid image dimensions");
    }
    
    const canvas = createCanvas(sourceWidth, sourceHeight);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error("Failed to get 2d context");
    ctx.drawImage(img, 0, 0, sourceWidth, sourceHeight);
    
    const imageData = ctx.getImageData(0, 0, sourceWidth, sourceHeight);
    srcMat = new cv.Mat(sourceHeight, sourceWidth, cv.CV_8UC4);
    srcMat.data.set(imageData.data);

    // map relative corners to absolute
    const absCorners = corners.map(c => ({
      x: c.x * sourceWidth,
      y: c.y * sourceHeight
    }));

    // Order the absolute corners consistently using our clockwise sort
    const ordered = orderCorners(absCorners);
    const tl = ordered[0];
    const tr = ordered[1];
    const br = ordered[2];
    const bl = ordered[3];

    const calculateDistance = (p1: Point, p2: Point) => Math.hypot(p1.x - p2.x, p1.y - p2.y);
    const topWidth = calculateDistance(tl, tr);
    const bottomWidth = calculateDistance(bl, br);
    const leftHeight = calculateDistance(tl, bl);
    const rightHeight = calculateDistance(tr, br);
    
    const width = Math.max(topWidth, bottomWidth);
    const height = Math.max(leftHeight, rightHeight);
    
    const isLandscape = width >= height;
    const targetRatio = 1.586;
    const maxSourceDim = Math.max(sourceWidth, sourceHeight);
    let targetWidth = isLandscape ? width : height;
    let targetHeight = targetWidth / targetRatio;
    
    if (targetWidth > maxSourceDim * 2) {
       targetWidth = maxSourceDim * 2;
       targetHeight = targetWidth / targetRatio;
    }
    
    targetWidth = Math.round(targetWidth);
    targetHeight = Math.round(targetHeight);

    let srcPts: any;
    if (isLandscape) {
       srcPts = cv.matFromArray(4, 1, cv.CV_32FC2, [
          tl.x, tl.y,
          tr.x, tr.y,
          br.x, br.y,
          bl.x, bl.y
       ]);
    } else {
       srcPts = cv.matFromArray(4, 1, cv.CV_32FC2, [
          bl.x, bl.y,
          tl.x, tl.y,
          tr.x, tr.y,
          br.x, br.y
       ]);
    }
    mats.push(srcPts);
    
    const dstPts = cv.matFromArray(4, 1, cv.CV_32FC2, [
      0, 0,
      targetWidth, 0,
      targetWidth, targetHeight,
      0, targetHeight
    ]);
    mats.push(dstPts);

    const transformMat = cv.getPerspectiveTransform(srcPts, dstPts);
    mats.push(transformMat);

    dstMat = new cv.Mat();
    cv.warpPerspective(srcMat, dstMat, transformMat, new cv.Size(targetWidth, targetHeight));

    const resultCanvas = createCanvas(targetWidth, targetHeight);
    const resCtx = resultCanvas.getContext('2d');
    
    const imgData = resCtx.createImageData(targetWidth, targetHeight);
    imgData.data.set(dstMat.data);
    resCtx.putImageData(imgData, 0, 0);

    const rectifiedBlob = await new Promise<Blob>((resolve, reject) => {
      if (resultCanvas.toBlob) {
        resultCanvas.toBlob((blob: Blob | null) => {
          if (blob) resolve(blob);
          else reject(new Error('Canvas toBlob failed'));
        }, 'image/png');
      } else if (resultCanvas.toBuffer) {
         const buffer = resultCanvas.toBuffer('image/png');
         const blob = new Blob([buffer], { type: 'image/png' });
         resolve(blob);
      } else {
         reject(new Error("toBlob not supported"));
      }
    });

    cleanup();

    return {
      status: 'corrected',
      rectifiedBlob,
    };
  } catch (err: any) {
    cleanup();
    return {
      status: 'failed',
      reason: err?.message || 'Exception during perspective correction',
    };
  }
}
