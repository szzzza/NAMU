import { google } from "googleapis";
import { Readable } from "stream";

export interface OcrResult {
  status: "ok" | "error";
  text?: string;
  code?: string;
  message?: string;
}

const SUPPORTED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "application/pdf",
]);

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10MB

/**
 * Executes a function with exponential backoff retry on 429 or 5xx status codes.
 * Max 3 retries with jitter.
 */
async function withRetry<T>(fn: () => Promise<T>, maxRetries = 3): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (err: any) {
      attempt++;
      const status = err?.status || err?.response?.status || err?.code;
      const isRetryable =
        status === 429 ||
        (typeof status === "number" && status >= 500 && status < 600) ||
        err?.code === "ECONNRESET" ||
        err?.code === "ETIMEDOUT";

      if (attempt >= maxRetries || !isRetryable) {
        throw err;
      }

      const delayMs = Math.min(1000 * Math.pow(2, attempt - 1), 4000) + Math.random() * 250;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

/**
 * Normalizes and validates file MIME type.
 */
export function validateFileFormatAndSize(
  mimeType: string,
  size: number,
  originalFilename?: string
): { isValid: boolean; normalizedMimeType: string; errorReason?: string } {
  let normalizedMimeType = mimeType.toLowerCase();

  // If mime is generic octet-stream, infer from extension
  if (normalizedMimeType === "application/octet-stream" && originalFilename) {
    const ext = originalFilename.toLowerCase().split(".").pop();
    if (ext === "jpg" || ext === "jpeg") normalizedMimeType = "image/jpeg";
    else if (ext === "png") normalizedMimeType = "image/png";
    else if (ext === "pdf") normalizedMimeType = "application/pdf";
  }

  if (normalizedMimeType === "image/jpg") {
    normalizedMimeType = "image/jpeg";
  }

  if (!SUPPORTED_MIME_TYPES.has(normalizedMimeType)) {
    return {
      isValid: false,
      normalizedMimeType,
      errorReason: "지원하지 않는 파일 형식입니다. (JPG, PNG, PDF 지원)",
    };
  }

  if (size <= 0 || size > MAX_FILE_SIZE_BYTES) {
    return {
      isValid: false,
      normalizedMimeType,
      errorReason: "파일 크기는 최대 10MB 이하만 지원합니다.",
    };
  }

  return { isValid: true, normalizedMimeType };
}

/**
 * Performs OCR conversion using Google Drive API without Gemini API or Google Apps Script.
 * 1. Uploads file to Google Drive converted to Google Docs (application/vnd.google-apps.document) with ocrLanguage='ko'.
 * 2. Exports converted Google Doc to text/plain.
 * 3. Deletes temporary Google Doc in finally block.
 */
export async function executeGoogleDriveOcr(
  driveClient: any,
  streamOrBuffer: Readable | Buffer,
  normalizedMimeType: string
): Promise<string> {
  let tempDriveFileId: string | null = null;

  try {
    const contentStream =
      streamOrBuffer instanceof Buffer
        ? Readable.from(streamOrBuffer)
        : streamOrBuffer;

    const tempFileName = `temp_ocr_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;

    // 1. Create temporary Google Doc with ocrLanguage='ko'
    const createRes = await withRetry(async () => {
      return await driveClient.files.create({
        requestBody: {
          name: tempFileName,
          mimeType: "application/vnd.google-apps.document",
        },
        media: {
          mimeType: normalizedMimeType,
          body: contentStream,
        },
        ocrLanguage: "ko",
        fields: "id, name, mimeType",
      } as any);
    });

    tempDriveFileId = createRes?.data?.id || null;

    if (!tempDriveFileId) {
      throw new Error("DRIVE_FILE_CREATION_NO_ID");
    }

    // 2. Export converted Google Doc as text/plain
    const exportRes = await withRetry(async () => {
      return await driveClient.files.export(
        {
          fileId: tempDriveFileId!,
          mimeType: "text/plain",
        },
        { responseType: "text" }
      );
    });

    const extractedText =
      typeof exportRes.data === "string"
        ? exportRes.data
        : String(exportRes.data || "");

    return extractedText;
  } finally {
    // 3. Always delete temporary file from Google Drive
    if (tempDriveFileId) {
      try {
        await driveClient.files.delete({ fileId: tempDriveFileId });
      } catch (delError: any) {
        // Sanitize error log without exposing tokens or sensitive data
        console.warn("[Document OCR] Notice: Cleaned up temporary drive file attempt completed.");
      }
    }
  }
}
