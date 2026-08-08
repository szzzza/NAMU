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
  const sortedByX = [...pts].sort((a, b) => a.x - b.x);
  const leftPts = [sortedByX[0], sortedByX[1]].sort((a, b) => a.y - b.y);
  const rightPts = [sortedByX[2], sortedByX[3]].sort((a, b) => a.y - b.y);
  return [leftPts[0], rightPts[0], rightPts[1], leftPts[1]];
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
      reason: 'OpenCV failed to load',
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

    const contours = new cv.MatVector();
    mats.push(contours);
    const hierarchy = new cv.Mat();
    mats.push(hierarchy);
    cv.findContours(edgesMat, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);

    let bestPoly: any = null;
    let maxArea = 0;
    const processedArea = processedMat.cols * processedMat.rows;

    for (let i = 0; i < contours.size(); ++i) {
      const cnt = contours.get(i);
      mats.push(cnt);
      const area = cv.contourArea(cnt, false);
      
      if (area < processedArea * 0.05 || area > processedArea * 0.95) continue;
      
      const perimeter = cv.arcLength(cnt, true);
      const approx = new cv.Mat();
      mats.push(approx);
      
      cv.approxPolyDP(cnt, approx, 0.02 * perimeter, true);
      
      if (approx.rows === 4 && cv.isContourConvex(approx)) {
        if (area > maxArea) {
          maxArea = area;
          bestPoly = approx;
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

    const corners: Point[] = [];
    for (let i = 0; i < 4; i++) {
      corners.push({
        x: bestPoly.data32S[i * 2] / scale,
        y: bestPoly.data32S[i * 2 + 1] / scale
      });
    }

    const orderedCorners = orderCorners(corners);
    
    const calculateDistance = (p1: Point, p2: Point) => Math.hypot(p1.x - p2.x, p1.y - p2.y);
    const topWidth = calculateDistance(orderedCorners[0], orderedCorners[1]);
    const bottomWidth = calculateDistance(orderedCorners[3], orderedCorners[2]);
    const leftHeight = calculateDistance(orderedCorners[0], orderedCorners[3]);
    const rightHeight = calculateDistance(orderedCorners[1], orderedCorners[2]);
    
    const width = Math.max(topWidth, bottomWidth);
    const height = Math.max(leftHeight, rightHeight);
    
    const isLandscape = width >= height;
    const currentRatio = isLandscape ? width / height : height / width;
    
    if (currentRatio < 1.3 || currentRatio > 1.9) {
      cleanup();
      return {
        status: 'not_found',
        confidence: 0,
        sourceDimensions: { width: sourceWidth, height: sourceHeight },
        reason: `Implausible card ratio: ${currentRatio.toFixed(2)}`,
      };
    }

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

    const tl = orderedCorners[0];
    const tr = orderedCorners[1];
    const br = orderedCorners[2];
    const bl = orderedCorners[3];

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
      confidence: 0.9,
      sourceDimensions: { width: sourceWidth, height: sourceHeight },
      corners: orderedCorners,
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
