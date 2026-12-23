import { createWorker, Worker } from "tesseract.js";

export interface OcrProgressUpdate {
  progress: number;
  status: string;
}

export interface OcrLayoutBox {
  text: string;
  bbox: { x0: number; y0: number; x1: number; y1: number };
}

export class OcrSession {
  private worker: Worker | null = null;
  private isTerminated = false;
  private currentParams: Record<string, string> = {
    tessedit_pageseg_mode: '3',
    tessedit_char_whitelist: '',
  };

  async getParameters(): Promise<Record<string, string>> {
    return { ...this.currentParams };
  }

  async init(languages: string = "eng", onProgress?: (update: OcrProgressUpdate) => void) {
    if (this.worker) return;
    this.worker = await createWorker(languages, 1, {
      logger: (m: any) => {
        if (!m) return;
        let statusText = "OCR 분석 준비 중...";
        let progressVal = 0.1;

        if (m.status === "loading tesseract core") {
          statusText = "OCR 엔진 코어 로딩 중...";
          progressVal = 0.15;
        } else if (m.status === "initializing api") {
          statusText = "OCR 언어 팩 초기화 중...";
          progressVal = 0.3;
        } else if (m.status === "recognizing text") {
          statusText = "문자 분석 및 인식 중...";
          progressVal = 0.4 + m.progress * 0.55;
        }

        onProgress?.({
          progress: Math.min(0.99, progressVal),
          status: statusText,
        });
      },
    });
  }

  async recognize(imageSource: File | Blob | string, options: any = {}, abortSignal?: AbortSignal): Promise<string> {
    if (!this.worker || this.isTerminated) throw new Error("Worker not initialized or already terminated");
    if (abortSignal?.aborted) throw new Error("OCR cancelled");

    const abortHandler = () => {
      this.terminate().catch(console.error);
    };
    abortSignal?.addEventListener("abort", abortHandler);

    try {
      const { data: { text } } = await this.worker.recognize(imageSource, options, {
        // Tesseract.js v7 uses 3rd arg for output configuration if needed, but recognize options is 2nd arg
      });
      if (abortSignal?.aborted) throw new Error("OCR cancelled");
      return text;
    } finally {
      abortSignal?.removeEventListener("abort", abortHandler);
    }
  }

  async recognizeWithLayout(
    imageSource: File | Blob | string,
    options: any = {},
    abortSignal?: AbortSignal
  ): Promise<{ text: string; lines: OcrLayoutBox[]; words: OcrLayoutBox[] }> {
    if (!this.worker || this.isTerminated) throw new Error("Worker not initialized or already terminated");
    if (abortSignal?.aborted) throw new Error("OCR cancelled");

    const abortHandler = () => {
      this.terminate().catch(console.error);
    };
    abortSignal?.addEventListener("abort", abortHandler);

    try {
      const { data } = await this.worker.recognize(imageSource, options, {
        text: true,
        blocks: true,
      });
      if (abortSignal?.aborted) throw new Error("OCR cancelled");

      const lines: OcrLayoutBox[] = [];
      const words: OcrLayoutBox[] = [];
      const blocks: any[] = Array.isArray((data as any)?.blocks) ? (data as any).blocks : [];
      for (const block of blocks) {
        const paragraphs: any[] = Array.isArray(block?.paragraphs) ? block.paragraphs : [];
        for (const p of paragraphs) {
          const pLines: any[] = Array.isArray(p?.lines) ? p.lines : [];
          for (const line of pLines) {
            if (line?.bbox && line?.text) {
              lines.push({ text: String(line.text), bbox: line.bbox });
            }
            const lWords: any[] = Array.isArray(line?.words) ? line.words : [];
            for (const w of lWords) {
              if (w?.bbox && w?.text) {
                words.push({ text: String(w.text), bbox: w.bbox });
              }
            }
          }
        }
      }
      return { text: data.text || "", lines, words };
    } finally {
      abortSignal?.removeEventListener("abort", abortHandler);
    }
  }

  async recognizeWithConfidence(imageSource: File | Blob | string, options: any = {}, abortSignal?: AbortSignal): Promise<{ text: string, confidence: number }> {
    if (!this.worker || this.isTerminated) throw new Error("Worker not initialized or already terminated");
    if (abortSignal?.aborted) throw new Error("OCR cancelled");

    const abortHandler = () => {
      this.terminate().catch(console.error);
    };
    abortSignal?.addEventListener("abort", abortHandler);

    try {
      const { data: { text, confidence } } = await this.worker.recognize(imageSource, options);
      if (abortSignal?.aborted) throw new Error("OCR cancelled");
      return { text, confidence };
    } finally {
      abortSignal?.removeEventListener("abort", abortHandler);
    }
  }

  async setParameters(params: any) {
    if (this.worker && !this.isTerminated) {
      await this.worker.setParameters(params);
      this.currentParams = { ...this.currentParams, ...params };
    }
  }

  async terminate() {
    if (this.worker && !this.isTerminated) {
      await this.worker.terminate();
      this.isTerminated = true;
    }
  }
}

/**
 * Runs OCR on a given image file/blob/URL with specific languages.
 * Automatically terminates the worker upon completion or error to prevent memory leaks.
 * Maintained for backward compatibility.
 */
export async function runOcrOnImage(
  imageSource: File | Blob | string,
  languages: string = "eng",
  onProgress?: (update: OcrProgressUpdate) => void,
  abortSignal?: AbortSignal,
  params?: Record<string, string>
): Promise<string> {
  if ((globalThis as any).__MOCK_OCR__) {
    onProgress?.({ progress: 0.5, status: "문자 분석 및 인식 중..." });
    onProgress?.({ progress: 1.0, status: "인식 결과 준비 완료" });
    return "등록번호: 123456-1234567 성명: HONG GILDONG 국적: CHINA";
  }
  const session = new OcrSession();
  try {
    if (abortSignal?.aborted) throw new Error("OCR cancelled");
    await session.init(languages, onProgress);
    if (params) {
      await session.setParameters(params);
    }
    const text = await session.recognize(imageSource, {}, abortSignal);
    onProgress?.({ progress: 1.0, status: "인식 결과 준비 완료" });
    return text;
  } finally {
    await session.terminate();
  }
}

