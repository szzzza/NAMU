import { loadOpenCv } from "./opencvLoader";
import { OcrSession } from "./ocrWorkerService";

export interface RobustOcrResult {
  bestValue: string;
  bestCandidateName: string;
  bestCandidateLabel: string;
  candidates: any[];
  diagnostics: {
    engineVersion: string;
    stage1Executed: boolean;
    stage1CropRect: { x: number, y: number, width: number, height: number } | null;
    stage1RawCandidates: any[];
    stage1ParsedCandidates: string[];
    stage1SelectedCandidate: string;
    stage1ReturnedEarly: boolean;
    stage2Executed: boolean;
    finalSelectedStage: "Stage 1" | "Stage 2" | "None";
    finalDate: string;
    failureReason: string | null;

    savedAnchorRegion: { x: number, y: number, width: number, height: number } | null;
    expandedSearchRegion: { x: number, y: number, width: number, height: number } | null;
    detectedTextLines: { x: number, y: number, width: number, height: number }[];
    wholeLineCandidates: any[];
    segmentedCharacterBoxes: { x: number, y: number, width: number, height: number }[];
    eachDigitOcrResult: any[];
    assembled8DigitValue: string;
    parsedValue: string;
    selectedCandidate: string;

    savedAnchorPixels?: { x: number, y: number, width: number, height: number } | null;
    savedAnchorPercentages?: { x: number, y: number, width: number, height: number } | null;
    expandedSearchPixels?: { x: number, y: number, width: number, height: number } | null;
    expandedSearchPercentages?: { x: number, y: number, width: number, height: number } | null;
    preparedImageDimensions?: { width: number, height: number } | null;
    coordinateSourceFormat?: "pixel" | "normalized";
    invalidRegionRejectionReason?: string | null;
  };
}

const loadCropImage = (blob: Blob): Promise<HTMLImageElement> => {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Failed to load crop image"));
    };
    img.src = url;
  });
};

const cropImageRegion = async (imageBlob: Blob, rect: { x: number, y: number, width: number, height: number }): Promise<Blob> => {
  const img = await loadCropImage(imageBlob);
  const canvas = document.createElement("canvas");
  canvas.width = rect.width;
  canvas.height = rect.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not get canvas context for cropping");
  ctx.drawImage(img, rect.x, rect.y, rect.width, rect.height, 0, 0, rect.width, rect.height);
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error("Failed to create cropped blob"));
    }, "image/png", 1.0);
  });
};

const matToBlob = async (mat: any): Promise<Blob> => {
  const cv = await loadOpenCv();
  const canvas = document.createElement("canvas");
  canvas.width = mat.cols;
  canvas.height = mat.rows;
  const rgba = new cv.Mat();
  if (mat.channels() === 1) {
    cv.cvtColor(mat, rgba, cv.COLOR_GRAY2RGBA);
  } else if (mat.channels() === 3) {
    cv.cvtColor(mat, rgba, cv.COLOR_RGB2RGBA);
  } else {
    mat.copyTo(rgba);
  }
  const imgData = new ImageData(
    new Uint8ClampedArray(rgba.data),
    rgba.cols,
    rgba.rows
  );
  canvas.getContext("2d")!.putImageData(imgData, 0, 0);
  rgba.delete();
  return new Promise<Blob>((resolve) => {
    canvas.toBlob((b) => resolve(b!), "image/png", 1.0);
  });
};

const sharpenImageData = (imgData: ImageData): ImageData => {
  const width = imgData.width;
  const height = imgData.height;
  const input = imgData.data;
  const output = new Uint8ClampedArray(input.length);
  for (let i = 0; i < input.length; i++) {
    output[i] = input[i];
  }
  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const idx = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) {
        const currentVal = input[idx + c];
        const topVal = input[((y - 1) * width + x) * 4 + c];
        const bottomVal = input[((y + 1) * width + x) * 4 + c];
        const leftVal = input[(y * width + (x - 1)) * 4 + c];
        const rightVal = input[(y * width + (x + 1)) * 4 + c];
        let sharpened = 5 * currentVal - topVal - bottomVal - leftVal - rightVal;
        if (sharpened < 0) sharpened = 0;
        if (sharpened > 255) sharpened = 255;
        output[idx + c] = sharpened;
      }
    }
  }
  return new ImageData(output, width, height);
};

const adaptiveThreshold = (imgData: ImageData, windowSize: number, C: number, invert: boolean = false): ImageData => {
  const width = imgData.width;
  const height = imgData.height;
  const input = imgData.data;
  const output = new Uint8ClampedArray(input.length);
  const grays = new Float32Array(width * height);
  for (let i = 0; i < input.length; i += 4) {
    const gray = 0.2126 * input[i] + 0.7152 * input[i + 1] + 0.0722 * input[i + 2];
    grays[i / 4] = gray;
  }
  const integral = new Float64Array(width * height);
  for (let y = 0; y < height; y++) {
    let sum = 0;
    for (let x = 0; x < width; x++) {
      sum += grays[y * width + x];
      if (y === 0) {
        integral[y * width + x] = sum;
      } else {
        integral[y * width + x] = integral[(y - 1) * width + x] + sum;
      }
    }
  }
  const halfWin = Math.floor(windowSize / 2);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const gray = grays[y * width + x];
      const x1 = Math.max(0, x - halfWin);
      const y1 = Math.max(0, y - halfWin);
      const x2 = Math.min(width - 1, x + halfWin);
      const y2 = Math.min(height - 1, y + halfWin);
      const count = (x2 - x1 + 1) * (y2 - y1 + 1);
      let sum = integral[y2 * width + x2];
      if (x1 > 0) sum -= integral[y2 * width + (x1 - 1)];
      if (y1 > 0) sum -= integral[(y1 - 1) * width + x2];
      if (x1 > 0 && y1 > 0) sum += integral[(y1 - 1) * width + (x1 - 1)];
      const avg = sum / count;
      let val = (gray >= avg - C) ? 255 : 0;
      if (invert) {
        val = 255 - val;
      }
      output[idx] = val;
      output[idx + 1] = val;
      output[idx + 2] = val;
      output[idx + 3] = 255;
    }
  }
  return new ImageData(output, width, height);
};

const parseIssueDate = (rawText: string): string => {
  if (!rawText) return "";
  const cleaned = rawText.trim().replace(/^[^0-9]+|[^0-9]+$/g, "");
  const dotRegex = /^(\d{4})\s*\.\s*(\d{2})\s*\.\s*(\d{2})$/;
  const dashRegex = /^(\d{4})\s*-\s*(\d{2})\s*-\s*(\d{2})$/;
  const slashRegex = /^(\d{4})\s*\/\s*(\d{2})\s*\/\s*(\d{2})$/;
  const spaceRegex = /^(\d{4})\s+(\d{2})\s+(\d{2})$/;
  const rawDigitsRegex = /^(\d{8})$/;
  let yearStr = "";
  let monthStr = "";
  let dayStr = "";
  let match = cleaned.match(dotRegex);
  if (!match) match = cleaned.match(dashRegex);
  if (!match) match = cleaned.match(slashRegex);
  if (!match) match = cleaned.match(spaceRegex);
  if (match) {
    yearStr = match[1];
    monthStr = match[2];
    dayStr = match[3];
  } else {
    const digitMatch = cleaned.match(rawDigitsRegex);
    if (digitMatch) {
      yearStr = digitMatch[1].slice(0, 4);
      monthStr = digitMatch[1].slice(4, 6);
      dayStr = digitMatch[1].slice(6, 8);
    }
  }
  if (!yearStr || !monthStr || !dayStr) {
    return "";
  }
  const year = parseInt(yearStr, 10);
  const month = parseInt(monthStr, 10);
  const day = parseInt(dayStr, 10);
  const isLeapYear = (y: number) => (y % 4 === 0 && y % 100 !== 0) || (y % 400 === 0);
  const daysInMonth = [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (month >= 1 && month <= 12) {
    if (day >= 1 && day <= daysInMonth[month - 1]) {
      return `${yearStr}-${monthStr}-${dayStr}`;
    }
  }
  return "";
};

const createBlackhatIssueDateCandidate = async (paddedCropBlob: Blob): Promise<Blob> => {
  const img = await loadCropImage(paddedCropBlob);
  const cv = await loadOpenCv();
  const tempCanvas = document.createElement("canvas");
  tempCanvas.width = img.width;
  tempCanvas.height = img.height;
  const tempCtx = tempCanvas.getContext("2d");
  if (!tempCtx) throw new Error("Could not get temp canvas context for OpenCV");
  tempCtx.drawImage(img, 0, 0);
  const imgData = tempCtx.getImageData(0, 0, img.width, img.height);
  const src = new cv.Mat(img.height, img.width, cv.CV_8UC4);
  src.data.set(imgData.data);
  const gray = new cv.Mat();
  cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
  const blackhat = new cv.Mat();
  const rectKernel = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(15, 15));
  cv.morphologyEx(gray, blackhat, cv.MORPH_BLACKHAT, rectKernel);
  const thresh = new cv.Mat();
  cv.threshold(blackhat, thresh, 0, 255, cv.THRESH_BINARY | cv.THRESH_OTSU);
  const closed = new cv.Mat();
  const closeKernel = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(3, 1));
  cv.morphologyEx(thresh, closed, cv.MORPH_CLOSE, closeKernel);
  const inverted = new cv.Mat();
  cv.bitwise_not(closed, inverted);
  const enlarged = new cv.Mat();
  const dsize = new cv.Size(img.width * 8, img.height * 8);
  cv.resize(inverted, enlarged, dsize, 0, 0, cv.INTER_CUBIC);
  const resultCanvas = document.createElement("canvas");
  resultCanvas.width = img.width * 8;
  resultCanvas.height = img.height * 8;
  const resultCtx = resultCanvas.getContext("2d");
  if (!resultCtx) throw new Error("Could not get result canvas context");
  const finalRgba = new cv.Mat();
  cv.cvtColor(enlarged, finalRgba, cv.COLOR_GRAY2RGBA);
  const finalImgData = new ImageData(
    new Uint8ClampedArray(finalRgba.data),
    finalRgba.cols,
    finalRgba.rows
  );
  resultCtx.putImageData(finalImgData, 0, 0);
  const resultBlob = await new Promise<Blob>((resolve, reject) => {
    resultCanvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error("Failed to create blackhat candidate blob"));
    }, "image/png", 1.0);
  });
  src.delete();
  gray.delete();
  rectKernel.delete();
  blackhat.delete();
  thresh.delete();
  closed.delete();
  closeKernel.delete();
  inverted.delete();
  enlarged.delete();
  finalRgba.delete();
  return resultBlob;
};

const createTightOriginalColorCandidate = async (tightCropBlob: Blob): Promise<Blob> => {
  const img = await loadCropImage(tightCropBlob);
  const cv = await loadOpenCv();
  const tempCanvas = document.createElement("canvas");
  tempCanvas.width = img.width;
  tempCanvas.height = img.height;
  const tempCtx = tempCanvas.getContext("2d");
  if (!tempCtx) throw new Error("Could not get temp canvas context");
  tempCtx.drawImage(img, 0, 0);
  const imgData = tempCtx.getImageData(0, 0, img.width, img.height);
  const src = new cv.Mat(img.height, img.width, cv.CV_8UC4);
  src.data.set(imgData.data);
  const rgb = new cv.Mat();
  cv.cvtColor(src, rgb, cv.COLOR_RGBA2RGB);
  const blurred = new cv.Mat();
  cv.medianBlur(rgb, blurred, 3);
  const enlarged = new cv.Mat();
  const dsize = new cv.Size(img.width * 6, img.height * 6);
  cv.resize(blurred, enlarged, dsize, 0, 0, cv.INTER_CUBIC);
  const sharpened = new cv.Mat();
  const kernelData = new Float32Array([
     0, -1,  0,
    -1,  5, -1,
     0, -1,  0
  ]);
  const kernel = cv.matFromArray(3, 3, cv.CV_32F, kernelData);
  cv.filter2D(enlarged, sharpened, -1, kernel);
  const finalRgba = new cv.Mat();
  cv.cvtColor(sharpened, finalRgba, cv.COLOR_RGB2RGBA);
  const resultCanvas = document.createElement("canvas");
  resultCanvas.width = img.width * 6;
  resultCanvas.height = img.height * 6;
  const resultCtx = resultCanvas.getContext("2d");
  if (!resultCtx) throw new Error("Could not get result canvas context");
  const finalImgData = new ImageData(
    new Uint8ClampedArray(finalRgba.data),
    finalRgba.cols,
    finalRgba.rows
  );
  resultCtx.putImageData(finalImgData, 0, 0);
  const resultBlob = await new Promise<Blob>((resolve, reject) => {
    resultCanvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error("Failed to create tight original color candidate blob"));
    }, "image/png", 1.0);
  });
  src.delete();
  rgb.delete();
  blurred.delete();
  enlarged.delete();
  kernel.delete();
  sharpened.delete();
  finalRgba.delete();
  return resultBlob;
};

const createDarkNeutralInkMaskCandidate = async (tightCropBlob: Blob): Promise<Blob> => {
  const img = await loadCropImage(tightCropBlob);
  const cv = await loadOpenCv();
  const tempCanvas = document.createElement("canvas");
  tempCanvas.width = img.width;
  tempCanvas.height = img.height;
  const tempCtx = tempCanvas.getContext("2d");
  if (!tempCtx) throw new Error("Could not get temp canvas context");
  tempCtx.drawImage(img, 0, 0);
  const imgData = tempCtx.getImageData(0, 0, img.width, img.height);
  const darkMat = new cv.Mat(img.height, img.width, cv.CV_8UC1);
  const darkData = new Uint8Array(img.width * img.height);
  for (let i = 0; i < imgData.data.length; i += 4) {
    const r = imgData.data[i];
    const g = imgData.data[i + 1];
    const b = imgData.data[i + 2];
    const maxVal = Math.max(r, g, b);
    darkData[i / 4] = 255 - maxVal;
  }
  darkMat.data.set(darkData);
  const threshMat = new cv.Mat();
  cv.threshold(darkMat, threshMat, 0, 255, cv.THRESH_BINARY | cv.THRESH_OTSU);
  const closeKernel = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(3, 1));
  const closedMat = new cv.Mat();
  cv.morphologyEx(threshMat, closedMat, cv.MORPH_CLOSE, closeKernel);
  const invertedMat = new cv.Mat();
  cv.bitwise_not(closedMat, invertedMat);
  const enlarged = new cv.Mat();
  const dsize = new cv.Size(img.width * 8, img.height * 8);
  cv.resize(invertedMat, enlarged, dsize, 0, 0, cv.INTER_CUBIC);
  const finalRgba = new cv.Mat();
  cv.cvtColor(enlarged, finalRgba, cv.COLOR_GRAY2RGBA);
  const resultCanvas = document.createElement("canvas");
  resultCanvas.width = img.width * 8;
  resultCanvas.height = img.height * 8;
  const resultCtx = resultCanvas.getContext("2d");
  if (!resultCtx) throw new Error("Could not get result canvas context");
  const finalImgData = new ImageData(
    new Uint8ClampedArray(finalRgba.data),
    finalRgba.cols,
    finalRgba.rows
  );
  resultCtx.putImageData(finalImgData, 0, 0);
  const resultBlob = await new Promise<Blob>((resolve, reject) => {
    resultCanvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error("Failed to create dark-neutral ink mask candidate blob"));
    }, "image/png", 1.0);
  });
  darkMat.delete();
  threshMat.delete();
  closeKernel.delete();
  closedMat.delete();
  invertedMat.delete();
  enlarged.delete();
  finalRgba.delete();
  return resultBlob;
};

const createOriginalColorIssueDateCandidate = async (paddedCropBlob: Blob): Promise<Blob> => {
  const img = await loadCropImage(paddedCropBlob);
  const cv = await loadOpenCv();
  const tempCanvas = document.createElement("canvas");
  tempCanvas.width = img.width;
  tempCanvas.height = img.height;
  const tempCtx = tempCanvas.getContext("2d");
  if (!tempCtx) throw new Error("Could not get temp canvas context");
  tempCtx.drawImage(img, 0, 0);
  const imgData = tempCtx.getImageData(0, 0, img.width, img.height);
  const src = new cv.Mat(img.height, img.width, cv.CV_8UC4);
  src.data.set(imgData.data);
  const rgb = new cv.Mat();
  cv.cvtColor(src, rgb, cv.COLOR_RGBA2RGB);
  const blurred = new cv.Mat();
  cv.medianBlur(rgb, blurred, 3);
  const enlarged = new cv.Mat();
  const dsize = new cv.Size(img.width * 4, img.height * 4);
  cv.resize(blurred, enlarged, dsize, 0, 0, cv.INTER_CUBIC);
  const sharpened = new cv.Mat();
  const kernelData = new Float32Array([
     0, -1,  0,
    -1,  5, -1,
     0, -1,  0
  ]);
  const kernel = cv.matFromArray(3, 3, cv.CV_32F, kernelData);
  cv.filter2D(enlarged, sharpened, -1, kernel);
  const finalRgba = new cv.Mat();
  cv.cvtColor(sharpened, finalRgba, cv.COLOR_RGB2RGBA);
  const resultCanvas = document.createElement("canvas");
  resultCanvas.width = img.width * 4;
  resultCanvas.height = img.height * 4;
  const resultCtx = resultCanvas.getContext("2d");
  if (!resultCtx) throw new Error("Could not get result canvas context");
  const finalImgData = new ImageData(
    new Uint8ClampedArray(finalRgba.data),
    finalRgba.cols,
    finalRgba.rows
  );
  resultCtx.putImageData(finalImgData, 0, 0);
  const resultBlob = await new Promise<Blob>((resolve, reject) => {
    resultCanvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error("Failed to create original-color candidate blob"));
    }, "image/png", 1.0);
  });
  src.delete();
  rgb.delete();
  blurred.delete();
  enlarged.delete();
  kernel.delete();
  sharpened.delete();
  finalRgba.delete();
  return resultBlob;
};

const createRedChannelIssueDateCandidate = async (paddedCropBlob: Blob): Promise<Blob> => {
  const img = await loadCropImage(paddedCropBlob);
  const cv = await loadOpenCv();
  const tempCanvas = document.createElement("canvas");
  tempCanvas.width = img.width;
  tempCanvas.height = img.height;
  const tempCtx = tempCanvas.getContext("2d");
  if (!tempCtx) throw new Error("Could not get temp canvas context");
  tempCtx.drawImage(img, 0, 0);
  const imgData = tempCtx.getImageData(0, 0, img.width, img.height);
  const redMat = new cv.Mat(img.height, img.width, cv.CV_8UC1);
  const redData = new Uint8Array(img.width * img.height);
  for (let i = 0; i < imgData.data.length; i += 4) {
    redData[i / 4] = imgData.data[i];
  }
  redMat.data.set(redData);
  const claheMat = new cv.Mat();
  try {
    const clahe = new cv.CLAHE(2.0, new cv.Size(8, 8));
    clahe.apply(redMat, claheMat);
    clahe.delete();
  } catch (e) {
    console.warn("OpenCV CLAHE failed, falling back to equalizeHist", e);
    try {
      cv.equalizeHist(redMat, claheMat);
    } catch (e2) {
      console.warn("equalizeHist failed, using raw channel", e2);
      redMat.copyTo(claheMat);
    }
  }
  const enlarged = new cv.Mat();
  const dsize = new cv.Size(img.width * 4, img.height * 4);
  cv.resize(claheMat, enlarged, dsize, 0, 0, cv.INTER_CUBIC);
  const finalRgba = new cv.Mat();
  cv.cvtColor(enlarged, finalRgba, cv.COLOR_GRAY2RGBA);
  const resultCanvas = document.createElement("canvas");
  resultCanvas.width = img.width * 4;
  resultCanvas.height = img.height * 4;
  const resultCtx = resultCanvas.getContext("2d");
  if (!resultCtx) throw new Error("Could not get result canvas context");
  const finalImgData = new ImageData(
    new Uint8ClampedArray(finalRgba.data),
    finalRgba.cols,
    finalRgba.rows
  );
  resultCtx.putImageData(finalImgData, 0, 0);
  const resultBlob = await new Promise<Blob>((resolve, reject) => {
    resultCanvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error("Failed to create red-channel candidate blob"));
    }, "image/png", 1.0);
  });
  redMat.delete();
  claheMat.delete();
  enlarged.delete();
  finalRgba.delete();
  return resultBlob;
};

const createGreenChannelIssueDateCandidate = async (paddedCropBlob: Blob): Promise<Blob> => {
  const img = await loadCropImage(paddedCropBlob);
  const cv = await loadOpenCv();
  const tempCanvas = document.createElement("canvas");
  tempCanvas.width = img.width;
  tempCanvas.height = img.height;
  const tempCtx = tempCanvas.getContext("2d");
  if (!tempCtx) throw new Error("Could not get temp canvas context");
  tempCtx.drawImage(img, 0, 0);
  const imgData = tempCtx.getImageData(0, 0, img.width, img.height);
  const greenMat = new cv.Mat(img.height, img.width, cv.CV_8UC1);
  const greenData = new Uint8Array(img.width * img.height);
  for (let i = 0; i < imgData.data.length; i += 4) {
    greenData[i / 4] = imgData.data[i + 1];
  }
  greenMat.data.set(greenData);
  const claheMat = new cv.Mat();
  try {
    const clahe = new cv.CLAHE(2.0, new cv.Size(8, 8));
    clahe.apply(greenMat, claheMat);
    clahe.delete();
  } catch (e) {
    console.warn("OpenCV CLAHE failed, falling back to equalizeHist", e);
    try {
      cv.equalizeHist(greenMat, claheMat);
    } catch (e2) {
      console.warn("equalizeHist failed, using raw channel", e2);
      greenMat.copyTo(claheMat);
    }
  }
  const enlarged = new cv.Mat();
  const dsize = new cv.Size(img.width * 4, img.height * 4);
  cv.resize(claheMat, enlarged, dsize, 0, 0, cv.INTER_CUBIC);
  const finalRgba = new cv.Mat();
  cv.cvtColor(enlarged, finalRgba, cv.COLOR_GRAY2RGBA);
  const resultCanvas = document.createElement("canvas");
  resultCanvas.width = img.width * 4;
  resultCanvas.height = img.height * 4;
  const resultCtx = resultCanvas.getContext("2d");
  if (!resultCtx) throw new Error("Could not get result canvas context");
  const finalImgData = new ImageData(
    new Uint8ClampedArray(finalRgba.data),
    finalRgba.cols,
    finalRgba.rows
  );
  resultCtx.putImageData(finalImgData, 0, 0);
  const resultBlob = await new Promise<Blob>((resolve, reject) => {
    resultCanvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error("Failed to create green-channel candidate blob"));
    }, "image/png", 1.0);
  });
  greenMat.delete();
  claheMat.delete();
  enlarged.delete();
  finalRgba.delete();
  return resultBlob;
};

const createIssueDateOcrCandidates = async (blob: Blob): Promise<{ grayscale: Blob, adaptive: Blob, invertedAdaptive: Blob }> => {
  const img = await loadCropImage(blob);
  const scale = 6;
  const width = img.width * scale;
  const height = img.height * scale;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not get canvas context");
  const toBlob = (canvasElement: HTMLCanvasElement): Promise<Blob> => {
    return new Promise((resolve, reject) => {
      canvasElement.toBlob((b) => {
        if (b) resolve(b);
        else reject(new Error("Failed to create blob"));
      }, "image/png", 1.0);
    });
  };
  ctx.drawImage(img, 0, 0, img.width, img.height, 0, 0, width, height);
  const imgData1 = ctx.getImageData(0, 0, width, height);
  const data1 = imgData1.data;
  for (let i = 0; i < data1.length; i += 4) {
    const gray = 0.2126 * data1[i] + 0.7152 * data1[i + 1] + 0.0722 * data1[i + 2];
    data1[i] = gray;
    data1[i + 1] = gray;
    data1[i + 2] = gray;
  }
  const sharpenedData = sharpenImageData(imgData1);
  ctx.putImageData(sharpenedData, 0, 0);
  const grayscaleBlob = await toBlob(canvas);
  ctx.drawImage(img, 0, 0, img.width, img.height, 0, 0, width, height);
  const imgData2 = ctx.getImageData(0, 0, width, height);
  const adaptiveData = adaptiveThreshold(imgData2, 15, 10, false);
  ctx.putImageData(adaptiveData, 0, 0);
  const adaptiveBlob = await toBlob(canvas);
  ctx.drawImage(img, 0, 0, img.width, img.height, 0, 0, width, height);
  const imgData3 = ctx.getImageData(0, 0, width, height);
  const invertedAdaptiveData = adaptiveThreshold(imgData3, 15, 10, true);
  ctx.putImageData(invertedAdaptiveData, 0, 0);
  const invertedAdaptiveBlob = await toBlob(canvas);
  return {
    grayscale: grayscaleBlob,
    adaptive: adaptiveBlob,
    invertedAdaptive: invertedAdaptiveBlob
  };
};

const detectTextLinesInSearchRegion = async (
  preparedImageBlob: Blob,
  searchX: number,
  searchY: number,
  searchWidth: number,
  searchHeight: number
): Promise<{ x: number, y: number, width: number, height: number }[]> => {
  const cv = await loadOpenCv();
  const searchCropBlob = await cropImageRegion(preparedImageBlob, {
    x: searchX,
    y: searchY,
    width: searchWidth,
    height: searchHeight
  });
  const img = await loadCropImage(searchCropBlob);
  const canvas = document.createElement("canvas");
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not get canvas context");
  ctx.drawImage(img, 0, 0);
  const imgData = ctx.getImageData(0, 0, img.width, img.height);
  const src = new cv.Mat(img.height, img.width, cv.CV_8UC4);
  src.data.set(imgData.data);
  const gray = new cv.Mat();
  cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
  const binary = new cv.Mat();
  cv.threshold(gray, binary, 0, 255, cv.THRESH_BINARY_INV + cv.THRESH_OTSU);
  const ksize = new cv.Size(25, 3);
  const kernel = cv.getStructuringElement(cv.MORPH_RECT, ksize);
  const dilated = new cv.Mat();
  cv.dilate(binary, dilated, kernel);
  const contours = new cv.MatVector();
  const hierarchy = new cv.Mat();
  cv.findContours(dilated, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);
  const lineBoxes: { x: number, y: number, width: number, height: number }[] = [];
  for (let i = 0; i < contours.size(); ++i) {
    const cnt = contours.get(i);
    const rect = cv.boundingRect(cnt);
    if (rect.height >= 8 && rect.width >= 40) {
      lineBoxes.push({
        x: searchX + rect.x,
        y: searchY + rect.y,
        width: rect.width,
        height: rect.height
      });
    }
  }
  src.delete();
  gray.delete();
  binary.delete();
  kernel.delete();
  dilated.delete();
  contours.delete();
  hierarchy.delete();
  return lineBoxes;
};

const runWholeLineCandidatesOnRegion = async (
  preparedImageBlob: Blob,
  rect: { x: number, y: number, width: number, height: number },
  preparedWidth: number,
  preparedHeight: number,
  sessionId: number,
  currentOcrSessionRef: { current: number },
  overrideHPad?: number,
  overrideVPad?: number
): Promise<{
  bestValue: string;
  bestCandidateName: string;
  bestCandidateLabel: string;
  candidates: any[];
} | null> => {
  const pX = rect.x;
  const pY = rect.y;
  const pW = rect.width;
  const pH = rect.height;
  const hPad = overrideHPad !== undefined ? overrideHPad : Math.round(pW * 0.15);
  const vPad = overrideVPad !== undefined ? overrideVPad : Math.round(pH * 0.20);
  let padX = pX - hPad;
  let padY = pY - vPad;
  let padW = pW + 2 * hPad;
  let padH = pH + 2 * vPad;
  if (padX < 0) {
    padW += padX;
    padX = 0;
  }
  if (padY < 0) {
    padH += padY;
    padY = 0;
  }
  if (padX + padW > preparedWidth) {
    padW = preparedWidth - padX;
  }
  if (padY + padH > preparedHeight) {
    padH = preparedHeight - padY;
  }
  const vPadTight = overrideVPad !== undefined ? overrideVPad : Math.round(pH * 0.05);
  let tightX = pX;
  let tightY = pY - vPadTight;
  let tightW = pW;
  let tightH = pH + 2 * vPadTight;
  if (tightX < 0) {
    tightW += tightX;
    tightX = 0;
  }
  if (tightY < 0) {
    tightH += tightY;
    tightY = 0;
  }
  if (tightX + tightW > preparedWidth) {
    tightW = preparedWidth - tightX;
  }
  if (tightY + tightH > preparedHeight) {
    tightH = preparedHeight - tightY;
  }
  const tightCropBlob = await cropImageRegion(preparedImageBlob, { x: tightX, y: tightY, width: tightW, height: tightH });
  const paddedCropBlob = await cropImageRegion(preparedImageBlob, { x: padX, y: padY, width: padW, height: padH });
  const tightOriginalColorBlob = await createTightOriginalColorCandidate(tightCropBlob);
  const darkNeutralInkMaskBlob = await createDarkNeutralInkMaskCandidate(tightCropBlob);
  const originalColorBlob = await createOriginalColorIssueDateCandidate(paddedCropBlob);
  const redChannelBlob = await createRedChannelIssueDateCandidate(paddedCropBlob);
  const greenChannelBlob = await createGreenChannelIssueDateCandidate(paddedCropBlob);
  const { grayscale, adaptive, invertedAdaptive } = await createIssueDateOcrCandidates(paddedCropBlob);
  const blackhatBlob = await createBlackhatIssueDateCandidate(paddedCropBlob);
  const issueDateResults: any[] = [];
  const validateAndFormatIssueDateCandidate = (rawText: string): { isValid: boolean; parsedValue: string } => {
    const parsed = parseIssueDate(rawText);
    return {
      isValid: parsed !== "",
      parsedValue: parsed
    };
  };
  const issueDateEngSession = new OcrSession();
  try {
    await issueDateEngSession.init("eng");
    const runCandidate = async (blob: Blob, psm: string, name: string, label: string) => {
      await issueDateEngSession.setParameters({
        tessedit_pageseg_mode: psm,
        tessedit_char_whitelist: "0123456789./-"
      });
      let text = "";
      let conf = 0;
      try {
        const res = await issueDateEngSession.recognizeWithConfidence(blob);
        text = res.text.trim();
        conf = res.confidence;
      } catch (e) {
        console.error(`Candidate ${name} failed`, e);
      }
      const val = validateAndFormatIssueDateCandidate(text);
      issueDateResults.push({
        name,
        label,
        rawText: text,
        confidence: conf,
        parsedValue: val.parsedValue,
        isValid: val.isValid,
      });
    };
    await runCandidate(tightOriginalColorBlob, "7", "candidate_tight_original_color_eng", "Tight Original-color (eng)");
    await runCandidate(darkNeutralInkMaskBlob, "7", "candidate_dark_neutral_ink_mask_eng", "Dark-neutral Ink Mask (eng)");
    await runCandidate(originalColorBlob, "7", "candidate_original_color_eng", "4x Original-color (eng)");
    await runCandidate(redChannelBlob, "7", "candidate_red_channel_eng", "4x Red-channel + CLAHE (eng)");
    await runCandidate(greenChannelBlob, "8", "candidate_green_channel_eng", "4x Green-channel + CLAHE (eng)");
    await runCandidate(blackhatBlob, "7", "candidate_issue_date_blackhat_eng", "8x Blackhat Morphology + Otsu (eng)");
    await runCandidate(grayscale, "7", "candidate_grayscale_eng", "6x Grayscale + Sharpening (eng)");
    await runCandidate(adaptive, "7", "candidate_adaptive_threshold_eng", "6x Adaptive Threshold (eng)");
    await runCandidate(invertedAdaptive, "7", "candidate_inverted_adaptive_eng", "6x Inverted Adaptive Threshold (eng)");
  } finally {
    await issueDateEngSession.terminate();
  }
  const best = issueDateResults.find(r => r.isValid);
  return {
    bestValue: best ? best.parsedValue : "",
    bestCandidateName: best ? best.name : "",
    bestCandidateLabel: best ? best.label : "",
    candidates: issueDateResults
  };
};

const runSegmentedDigitFallback = async (
  preparedImageBlob: Blob,
  rect: { x: number, y: number, width: number, height: number }
): Promise<{
  bestValue: string;
  bestCandidateName: string;
  bestCandidateLabel: string;
  segmentedCharacterBoxes: any[];
  eachDigitOcrResult: any[];
  assembled8DigitValue: string;
} | null> => {
  const cv = await loadOpenCv();
  const cropBlob = await cropImageRegion(preparedImageBlob, rect);
  const img = await loadCropImage(cropBlob);
  const scale = 8;
  const enlargedWidth = img.width * scale;
  const enlargedHeight = img.height * scale;
  const canvas = document.createElement("canvas");
  canvas.width = enlargedWidth;
  canvas.height = enlargedHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not get canvas context for segmented-digit fallback");
  ctx.drawImage(img, 0, 0, img.width, img.height, 0, 0, enlargedWidth, enlargedHeight);
  const imgData = ctx.getImageData(0, 0, enlargedWidth, enlargedHeight);
  const src = new cv.Mat(enlargedHeight, enlargedWidth, cv.CV_8UC4);
  src.data.set(imgData.data);
  const gray = new cv.Mat();
  cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
  const clahe = new cv.CLAHE(2.0, new cv.Size(8, 8));
  const claheDst = new cv.Mat();
  clahe.apply(gray, claheDst);
  clahe.delete();
  const sharpened = new cv.Mat();
  const kernelData = new Float32Array([
     0, -0.5,  0,
    -0.5,  3,  -0.5,
     0, -0.5,  0
  ]);
  const kernel = cv.matFromArray(3, 3, cv.CV_32F, kernelData);
  cv.filter2D(claheDst, sharpened, -1, kernel);
  kernel.delete();
  const otsu = new cv.Mat();
  cv.threshold(sharpened, otsu, 0, 255, cv.THRESH_BINARY_INV + cv.THRESH_OTSU);
  const adaptive = new cv.Mat();
  cv.adaptiveThreshold(sharpened, adaptive, 255, cv.ADAPTIVE_THRESH_GAUSSIAN_C, cv.THRESH_BINARY_INV, 21, 5);
  const digitSession = new OcrSession();
  await digitSession.init("eng");
  await digitSession.setParameters({
    tessedit_pageseg_mode: "10",
    tessedit_char_whitelist: "0123456789"
  });
  try {
    const variants = [
      { name: "otsu", mat: otsu, label: "Otsu Segmented-Digit" },
      { name: "adaptive", mat: adaptive, label: "Adaptive Segmented-Digit" }
    ];
    for (const variant of variants) {
      const contours = new cv.MatVector();
      const hierarchy = new cv.Mat();
      cv.findContours(variant.mat, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);
      const charBoxes: { x: number, y: number, width: number, height: number }[] = [];
      for (let i = 0; i < contours.size(); ++i) {
        const cnt = contours.get(i);
        const box = cv.boundingRect(cnt);
        const minHeight = enlargedHeight * 0.35;
        const maxHeight = enlargedHeight * 0.95;
        const minWidth = 10;
        if (box.height >= minHeight && box.height <= maxHeight && box.width >= minWidth && box.width < enlargedWidth * 0.25) {
          charBoxes.push(box);
        }
      }
      contours.delete();
      hierarchy.delete();
      charBoxes.sort((a, b) => a.x - b.x);
      if (charBoxes.length === 8) {
        let assembledDigits = "";
        const eachDigitOcrResult: any[] = [];
        let isValidSequence = true;
        for (let i = 0; i < charBoxes.length; ++i) {
          const box = charBoxes[i];
          const charRoi = variant.mat.roi(box);
          const bordered = new cv.Mat();
          cv.copyMakeBorder(charRoi, bordered, 12, 12, 12, 12, cv.BORDER_CONSTANT, new cv.Scalar(0, 0, 0, 255));
          const invertedDigit = new cv.Mat();
          cv.bitwise_not(bordered, invertedDigit);
          const digitBlob = await matToBlob(invertedDigit);
          charRoi.delete();
          bordered.delete();
          invertedDigit.delete();
          let digitChar = "";
          let confidence = 0;
          try {
            const res = await digitSession.recognizeWithConfidence(digitBlob);
            digitChar = res.text.trim().replace(/[^0-9]/g, "");
            confidence = res.confidence;
          } catch (err) {
            console.error(`Failed to OCR digit ${i}`, err);
          }
          if (digitChar.length !== 1) {
            isValidSequence = false;
            break;
          }
          assembledDigits += digitChar;
          eachDigitOcrResult.push({
            digitIndex: i,
            text: digitChar,
            confidence
          });
        }
        if (isValidSequence && assembledDigits.length === 8) {
          const parsed = parseIssueDate(assembledDigits);
          if (parsed !== "") {
            src.delete();
            gray.delete();
            claheDst.delete();
            sharpened.delete();
            otsu.delete();
            adaptive.delete();
            return {
              bestValue: parsed,
              bestCandidateName: `segmented_digit_fallback_${variant.name}`,
              bestCandidateLabel: variant.label,
              segmentedCharacterBoxes: charBoxes,
              eachDigitOcrResult,
              assembled8DigitValue: assembledDigits
            };
          }
        }
      }
    }
  } finally {
    await digitSession.terminate();
  }
  src.delete();
  gray.delete();
  claheDst.delete();
  sharpened.delete();
  otsu.delete();
  adaptive.delete();
  return null;
};

export const runRobustIssueDateOcr = async (
  preparedImageBlob: Blob,
  anchorRegion: { x: number, y: number, width: number, height: number },
  preparedWidth: number,
  preparedHeight: number,
  sessionId: number,
  currentOcrSessionRef: { current: number }
): Promise<RobustOcrResult> => {
  const diagnostics: RobustOcrResult["diagnostics"] = {
    engineVersion: "issue-date-tight-first-v1",
    stage1Executed: false,
    stage1CropRect: null,
    stage1RawCandidates: [],
    stage1ParsedCandidates: [],
    stage1SelectedCandidate: "None",
    stage1ReturnedEarly: false,
    stage2Executed: false,
    finalSelectedStage: "None",
    finalDate: "",
    failureReason: null,

    savedAnchorRegion: anchorRegion,
    expandedSearchRegion: null,
    detectedTextLines: [],
    wholeLineCandidates: [],
    segmentedCharacterBoxes: [],
    eachDigitOcrResult: [],
    assembled8DigitValue: "",
    parsedValue: "",
    selectedCandidate: "None"
  };
  try {
    // 1. Resolve source coordinate format (normalized 0-1 vs pixel)
    const isNormalized = 
      anchorRegion &&
      anchorRegion.x >= 0 && anchorRegion.x <= 1 &&
      anchorRegion.y >= 0 && anchorRegion.y <= 1 &&
      anchorRegion.width >= 0 && anchorRegion.width <= 1 &&
      anchorRegion.height >= 0 && anchorRegion.height <= 1;

    const sourceFormat = isNormalized ? "normalized" : "pixel";

    let canonicalX = anchorRegion.x;
    let canonicalY = anchorRegion.y;
    let canonicalWidth = anchorRegion.width;
    let canonicalHeight = anchorRegion.height;

    if (isNormalized) {
      canonicalX = anchorRegion.x * 1200;
      canonicalY = anchorRegion.y * 756;
      canonicalWidth = anchorRegion.width * 1200;
      canonicalHeight = anchorRegion.height * 756;
    }

    // 2. Scale from 1200x756 base space to current preparedWidth and preparedHeight
    const scaleX = preparedWidth / 1200;
    const scaleY = preparedHeight / 756;

    let pixelX = canonicalX * scaleX;
    let pixelY = canonicalY * scaleY;
    let pixelWidth = canonicalWidth * scaleX;
    let pixelHeight = canonicalHeight * scaleY;

    // 3. Guarantee valid pixel coordinates and dimensions
    pixelX = Math.max(0, Math.round(pixelX));
    pixelY = Math.max(0, Math.round(pixelY));
    pixelWidth = Math.round(pixelWidth);
    pixelHeight = Math.round(pixelHeight);

    if (pixelWidth <= 0) pixelWidth = 1;
    if (pixelHeight <= 0) pixelHeight = 1;

    if (pixelX >= preparedWidth) {
      pixelX = preparedWidth - 1;
      pixelWidth = 1;
    } else if (pixelX + pixelWidth > preparedWidth) {
      pixelWidth = preparedWidth - pixelX;
    }

    if (pixelY >= preparedHeight) {
      pixelY = preparedHeight - 1;
      pixelHeight = 1;
    } else if (pixelY + pixelHeight > preparedHeight) {
      pixelHeight = preparedHeight - pixelY;
    }

    diagnostics.savedAnchorPixels = {
      x: pixelX,
      y: pixelY,
      width: pixelWidth,
      height: pixelHeight
    };
    diagnostics.savedAnchorPercentages = {
      x: pixelX / preparedWidth,
      y: pixelY / preparedHeight,
      width: pixelWidth / preparedWidth,
      height: pixelHeight / preparedHeight
    };
    diagnostics.preparedImageDimensions = {
      width: preparedWidth,
      height: preparedHeight
    };
    diagnostics.coordinateSourceFormat = sourceFormat;

    // ==========================================
    // STAGE 1: Exact Resolved Anchor (No H-Pad, Max 5% V-Pad)
    // ==========================================
    diagnostics.stage1Executed = true;
    const stage1VPad = Math.round(pixelHeight * 0.05);
    const stage1X = pixelX;
    const stage1Y = Math.max(0, pixelY - stage1VPad);
    const stage1W = pixelWidth;
    const stage1H = (pixelY + pixelHeight + stage1VPad > preparedHeight) ? (preparedHeight - stage1Y) : (pixelHeight + 2 * stage1VPad);
    diagnostics.stage1CropRect = {
      x: stage1X,
      y: stage1Y,
      width: stage1W,
      height: stage1H
    };

    console.log("Stage 1 execution: resolving anchor with tight vertical padding...");
    const stage1Res = await runWholeLineCandidatesOnRegion(
      preparedImageBlob,
      { x: pixelX, y: pixelY, width: pixelWidth, height: pixelHeight },
      preparedWidth,
      preparedHeight,
      sessionId,
      currentOcrSessionRef,
      0, // hPad override = 0
      stage1VPad // vPad override = 5%
    );

    let stage1RawCandidates: any[] = [];
    let stage1ParsedCandidates: string[] = [];
    let stage1SelectedCandidate = "None";
    let stage1ReturnedEarly = false;

    if (stage1Res) {
      stage1RawCandidates = stage1Res.candidates;
      stage1ParsedCandidates = stage1Res.candidates.map(c => c.parsedValue).filter(v => v !== "");
      diagnostics.wholeLineCandidates.push(...stage1Res.candidates);

      const bestStage1 = stage1Res.candidates.find(c => c.isValid);
      if (bestStage1) {
        stage1SelectedCandidate = bestStage1.name;
        stage1ReturnedEarly = true;
        diagnostics.stage1RawCandidates = stage1Res.candidates;
        diagnostics.stage1ParsedCandidates = stage1ParsedCandidates;
        diagnostics.stage1SelectedCandidate = stage1SelectedCandidate;
        diagnostics.stage1ReturnedEarly = true;
        diagnostics.stage2Executed = false;
        diagnostics.finalSelectedStage = "Stage 1";
        diagnostics.finalDate = bestStage1.parsedValue;
        diagnostics.parsedValue = bestStage1.parsedValue;
        diagnostics.selectedCandidate = bestStage1.name;
        diagnostics.invalidRegionRejectionReason = "None";

        console.log(`Stage 1 early return with date: ${bestStage1.parsedValue} (${bestStage1.name})`);

        return {
          bestValue: bestStage1.parsedValue,
          bestCandidateName: bestStage1.name,
          bestCandidateLabel: bestStage1.label,
          candidates: stage1Res.candidates,
          diagnostics
        };
      }
    }

    diagnostics.stage1RawCandidates = stage1RawCandidates;
    diagnostics.stage1ParsedCandidates = stage1ParsedCandidates;
    diagnostics.stage1SelectedCandidate = "None";
    diagnostics.stage1ReturnedEarly = false;

    // ==========================================
    // STAGE 2: 35% x 60% Anchor-Relative Expanded Search
    // ==========================================
    diagnostics.stage2Executed = true;
    diagnostics.finalSelectedStage = "Stage 2";

    const anchorCenterX = pixelX + pixelWidth / 2;
    const anchorCenterY = pixelY + pixelHeight / 2;

    const leftExpansion = pixelWidth * 0.35;
    const rightExpansion = pixelWidth * 0.35;
    const topExpansion = pixelHeight * 0.60;
    const bottomExpansion = pixelHeight * 0.60;

    let searchX = Math.round(pixelX - leftExpansion);
    let searchY = Math.round(pixelY - topExpansion);
    let searchWidth = Math.round(pixelWidth * 1.70);
    let searchHeight = Math.round(pixelHeight * 2.20);

    // Round and clamp the rectangle to the prepared-image boundaries
    const x1 = Math.max(0, searchX);
    const y1 = Math.max(0, searchY);
    const x2 = Math.min(preparedWidth, searchX + searchWidth);
    const y2 = Math.min(preparedHeight, searchY + searchHeight);

    searchX = x1;
    searchY = y1;
    searchWidth = x2 - x1;
    searchHeight = y2 - y1;

    if (searchWidth <= 0) searchWidth = 1;
    if (searchHeight <= 0) searchHeight = 1;

    // Show Diagnostics
    console.log("--- Robust IssueDate OCR Diagnostics ---");
    console.log(`Prepared image dimensions: ${preparedWidth}x${preparedHeight}`);
    console.log(`Resolved anchor rectangle in pixels: x=${pixelX}, y=${pixelY}, w=${pixelWidth}, h=${pixelHeight}`);
    console.log(`Expansion amount for each side in pixels: Left=${Math.round(leftExpansion)}, Right=${Math.round(rightExpansion)}, Top=${Math.round(topExpansion)}, Bottom=${Math.round(bottomExpansion)}`);
    console.log(`Final search rectangle in pixels: x=${searchX}, y=${searchY}, w=${searchWidth}, h=${searchHeight}`);
    console.log(`Final search rectangle as percentages: x=${(searchX / preparedWidth).toFixed(4)}, y=${(searchY / preparedHeight).toFixed(4)}, w=${(searchWidth / preparedWidth).toFixed(4)}, h=${(searchHeight / preparedHeight).toFixed(4)}`);
    console.log(`Search width and height: ${searchWidth}px x ${searchHeight}px`);

    if (searchWidth > pixelWidth * 2.5) {
      console.warn(`WARNING: searchWidth (${searchWidth}) is greater than anchorWidth * 2.5 (${pixelWidth * 2.5})!`);
    }
    if (searchHeight > pixelHeight * 3) {
      console.warn(`WARNING: searchHeight (${searchHeight}) is greater than anchorHeight * 3 (${pixelHeight * 3})!`);
    }

    let invalidReason: string | null = null;
    if (!anchorRegion || typeof anchorRegion.x !== "number" || isNaN(anchorRegion.x) ||
        typeof anchorRegion.y !== "number" || isNaN(anchorRegion.y) ||
        typeof anchorRegion.width !== "number" || isNaN(anchorRegion.width) ||
        typeof anchorRegion.height !== "number" || isNaN(anchorRegion.height)) {
      invalidReason = "Anchor coordinates are missing or contain non-numeric values";
    } else if (anchorRegion.width <= 0 || anchorRegion.height <= 0) {
      invalidReason = "Anchor dimensions must be positive";
    }

    diagnostics.expandedSearchPixels = {
      x: searchX,
      y: searchY,
      width: searchWidth,
      height: searchHeight
    };
    diagnostics.expandedSearchPercentages = {
      x: searchX / preparedWidth,
      y: searchY / preparedHeight,
      width: searchWidth / preparedWidth,
      height: searchHeight / preparedHeight
    };
    diagnostics.invalidRegionRejectionReason = invalidReason || "None";

    diagnostics.expandedSearchRegion = {
      x: searchX / preparedWidth,
      y: searchY / preparedHeight,
      width: searchWidth / preparedWidth,
      height: searchHeight / preparedHeight
    };

    const detectedLines = await detectTextLinesInSearchRegion(
      preparedImageBlob,
      searchX,
      searchY,
      searchWidth,
      searchHeight
    );
    diagnostics.detectedTextLines = detectedLines.map(line => ({
      x: line.x / preparedWidth,
      y: line.y / preparedHeight,
      width: line.width / preparedWidth,
      height: line.height / preparedHeight
    }));
    detectedLines.sort((a, b) => {
      const centerY_A = a.y + a.height / 2;
      const centerY_B = b.y + b.height / 2;
      return Math.abs(centerY_A - anchorCenterY) - Math.abs(centerY_B - anchorCenterY);
    });
    for (const line of detectedLines) {
      const lineRes = await runWholeLineCandidatesOnRegion(
        preparedImageBlob,
        line,
        preparedWidth,
        preparedHeight,
        sessionId,
        currentOcrSessionRef
      );
      if (lineRes) {
        diagnostics.wholeLineCandidates.push(...lineRes.candidates);
        if (lineRes.bestValue !== "") {
          diagnostics.parsedValue = lineRes.bestValue;
          diagnostics.selectedCandidate = lineRes.bestCandidateName;
          diagnostics.finalDate = lineRes.bestValue;
          console.log(`OCR result and selected candidate: ${lineRes.bestValue} (${lineRes.bestCandidateName})`);
          return {
            bestValue: lineRes.bestValue,
            bestCandidateName: lineRes.bestCandidateName,
            bestCandidateLabel: lineRes.bestCandidateLabel,
            candidates: lineRes.candidates,
            diagnostics
          };
        }
      }
    }
    for (const line of detectedLines.slice(0, 2)) {
      const fallbackRes = await runSegmentedDigitFallback(preparedImageBlob, line);
      if (fallbackRes) {
        diagnostics.segmentedCharacterBoxes = fallbackRes.segmentedCharacterBoxes.map(b => ({
          x: b.x / (line.width * 8),
          y: b.y / (line.height * 8),
          width: b.width / (line.width * 8),
          height: b.height / (line.height * 8)
        }));
        diagnostics.eachDigitOcrResult = fallbackRes.eachDigitOcrResult;
        diagnostics.assembled8DigitValue = fallbackRes.assembled8DigitValue;
        diagnostics.parsedValue = fallbackRes.bestValue;
        diagnostics.selectedCandidate = fallbackRes.bestCandidateName;
        diagnostics.finalDate = fallbackRes.bestValue;
        console.log(`OCR result and selected candidate: ${fallbackRes.bestValue} (${fallbackRes.bestCandidateName})`);
        return {
          bestValue: fallbackRes.bestValue,
          bestCandidateName: fallbackRes.bestCandidateName,
          bestCandidateLabel: fallbackRes.bestCandidateLabel,
          candidates: [{
            name: fallbackRes.bestCandidateName,
            label: fallbackRes.bestCandidateLabel,
            rawText: fallbackRes.assembled8DigitValue,
            confidence: 90,
            parsedValue: fallbackRes.bestValue,
            isValid: true
          }],
          diagnostics
        };
      }
    }
    const absoluteAnchorRect = {
      x: Math.round(anchorRegion.x * preparedWidth),
      y: Math.round(anchorRegion.y * preparedHeight),
      width: Math.round(anchorRegion.width * preparedWidth),
      height: Math.round(anchorRegion.height * preparedHeight)
    };
    const anchorRes = await runWholeLineCandidatesOnRegion(
      preparedImageBlob,
      absoluteAnchorRect,
      preparedWidth,
      preparedHeight,
      sessionId,
      currentOcrSessionRef
    );
    if (anchorRes) {
      diagnostics.wholeLineCandidates.push(...anchorRes.candidates);
      if (anchorRes.bestValue !== "") {
        diagnostics.parsedValue = anchorRes.bestValue;
        diagnostics.selectedCandidate = anchorRes.bestCandidateName;
        diagnostics.finalDate = anchorRes.bestValue;
        console.log(`OCR result and selected candidate: ${anchorRes.bestValue} (${anchorRes.bestCandidateName})`);
        return {
          bestValue: anchorRes.bestValue,
          bestCandidateName: anchorRes.bestCandidateName,
          bestCandidateLabel: anchorRes.bestCandidateLabel,
          candidates: anchorRes.candidates,
          diagnostics
        };
      }
    }
    diagnostics.finalSelectedStage = "None";
    diagnostics.finalDate = "";
    diagnostics.failureReason = "모든 다각도 OCR 및 세그먼트 분석에 실패했습니다. 올바른 발급일자 영역을 재조정해주세요.";
  } catch (err: any) {
    console.error("Robust issueDate OCR crashed:", err);
    diagnostics.failureReason = err?.message || "분석 프로세스 오류";
  }
  console.log(`OCR result and selected candidate: None (None)`);
  return {
    bestValue: "",
    bestCandidateName: "None",
    bestCandidateLabel: "없음",
    candidates: [],
    diagnostics
  };
};
