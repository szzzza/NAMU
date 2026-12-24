import { useEffect, useState } from "react";
import { auth } from "../firebase";
import { openDocumentPreview } from "./documentPreviewStore";

export class ApiAuthError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiAuthError";
    this.status = status;
  }
}

const MAX_BLOB_CACHE_SIZE = 100;
const driveBlobUrlCache = new Map<string, string>();
const driveBlobInFlight = new Map<string, Promise<string>>();

export interface FetchedDriveBlob {
  blob: Blob;
  contentType: string;
  fileName?: string;
}

/**
 * Extracts Google Drive file ID from common Google Drive file URLs.
 * Returns null for Drive folders, search pages, or non-Drive URLs.
 */
export function extractGoogleDriveFileId(url?: string | null): string | null {
  if (!url || typeof url !== "string") return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  // Never treat Drive folders or search URLs as files
  if (/drive\.google\.com\/drive\/(folders|u\/\d+\/folders|search)/i.test(trimmed)) {
    return null;
  }
  const filePathMatch = trimmed.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]{10,})/i);
  if (filePathMatch?.[1]) return filePathMatch[1];

  const openOrUcMatch = trimmed.match(/drive\.google\.com\/(?:open|uc)\?[^#]*\bid=([a-zA-Z0-9_-]{10,})/i);
  if (openOrUcMatch?.[1]) return openOrUcMatch[1];

  const lh3Match = trimmed.match(/lh3\.googleusercontent\.com\/d\/([a-zA-Z0-9_-]{10,})/i);
  if (lh3Match?.[1]) return lh3Match[1];

  // Protected internal URL with fileId param or path
  const apiActionMatch = trimmed.match(/\/api\/drive-action\?[^#]*\bfileId=([^&]+)/i);
  if (apiActionMatch?.[1]) {
    try {
      return decodeURIComponent(apiActionMatch[1]);
    } catch {
      return apiActionMatch[1];
    }
  }
  const apiPathMatch = trimmed.match(/\/api\/drive-(?:image|file|download)\/([^/?#]+)/i);
  if (apiPathMatch?.[1]) {
    try {
      return decodeURIComponent(apiPathMatch[1]);
    } catch {
      return apiPathMatch[1];
    }
  }
  return null;
}

/**
 * Parses Content-Disposition header to recover the original UTF-8 filename.
 */
export function parseContentDispositionFileName(disposition?: string | null): string | undefined {
  if (!disposition) return undefined;
  const utf8Match = disposition.match(/filename\*=UTF-8''([^;]+)/i);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1].trim());
    } catch {
      return utf8Match[1].trim();
    }
  }
  const simpleMatch = disposition.match(/filename="?([^";]+)"?/i);
  if (simpleMatch?.[1]) {
    const raw = simpleMatch[1].trim();
    try {
      return decodeURIComponent(raw);
    } catch {
      return raw;
    }
  }
  return undefined;
}

/**
 * Checks whether a URL points to a protected internal Drive file/image API endpoint.
 */
export function isProtectedDriveUrl(url?: string | null): boolean {
  if (!url || typeof url !== "string") return false;
  const trimmed = url.trim();
  if (!trimmed) return false;
  if (
    trimmed.startsWith("/api/drive-action") ||
    trimmed.startsWith("/api/drive-image/") ||
    trimmed.startsWith("/api/drive-file/") ||
    trimmed.startsWith("/api/drive-download/")
  ) {
    // Public signature endpoints never require staff auth
    if (
      trimmed.includes("action=GET_SIGNATURE_TOKEN") ||
      trimmed.includes("action=SUBMIT_SIGNATURE")
    ) {
      return false;
    }
    return true;
  }
  try {
    const parsed = new URL(trimmed, typeof window !== "undefined" ? window.location.origin : "http://localhost");
    const sameOrigin = typeof window !== "undefined" ? parsed.origin === window.location.origin : false;
    if (!sameOrigin) return false;
    const p = parsed.pathname;
    if (
      p === "/api/drive-action" &&
      (parsed.searchParams.get("action") === "GET_SIGNATURE_TOKEN" ||
        parsed.searchParams.get("action") === "SUBMIT_SIGNATURE")
    ) {
      return false;
    }
    return (
      p === "/api/drive-action" ||
      p.startsWith("/api/drive-image/") ||
      p.startsWith("/api/drive-file/") ||
      p.startsWith("/api/drive-download/")
    );
  } catch {
    return false;
  }
}

/**
 * Returns Authorization header with the current Firebase user's ID token.
 * Throws ApiAuthError(401) if the user is not signed in.
 */
export async function getAuthHeaders(
  extraHeaders: Record<string, string> = {},
  forceRefresh = false
): Promise<Record<string, string>> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new ApiAuthError(401, "다시 로그인해 주세요");
  }
  try {
    const idToken = await currentUser.getIdToken(forceRefresh);
    if (!idToken) {
      throw new ApiAuthError(401, "다시 로그인해 주세요");
    }
    return {
      ...extraHeaders,
      Authorization: `Bearer ${idToken}`,
    };
  } catch (err) {
    if (err instanceof ApiAuthError) throw err;
    throw new ApiAuthError(401, "다시 로그인해 주세요");
  }
}

function normalizeHeaders(headersInit?: HeadersInit): Record<string, string> {
  const out: Record<string, string> = {};
  if (!headersInit) return out;
  if (headersInit instanceof Headers) {
    headersInit.forEach((v, k) => {
      out[k] = v;
    });
  } else if (Array.isArray(headersInit)) {
    for (const [k, v] of headersInit) {
      out[k] = v;
    }
  } else {
    Object.assign(out, headersInit);
  }
  return out;
}

/**
 * Wrapper around fetch for protected `/api/*` endpoints that attaches the
 * Firebase ID token in the Authorization header and retries once on 401 with a refreshed token.
 */
export async function fetchAuthenticatedApi(
  url: string,
  init: RequestInit = {}
): Promise<Response> {
  const baseHeaders = normalizeHeaders(init.headers);
  const headers = await getAuthHeaders(baseHeaders, false);
  let res = await fetch(url, { ...init, headers });

  if (res.status === 401 && auth.currentUser) {
    try {
      const freshHeaders = await getAuthHeaders(baseHeaders, true);
      res = await fetch(url, { ...init, headers: freshHeaders });
    } catch {
      // Keep original 401 response
    }
  }

  return res;
}

function normalizeDriveFetchUrl(urlOrFileId: string, download = false): string {
  const trimmed = (urlOrFileId || "").trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("/api/") || trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    if (download && trimmed.includes("/api/drive-action") && !trimmed.includes("download=1")) {
      return `${trimmed}${trimmed.includes("?") ? "&" : "?"}download=1`;
    }
    return trimmed;
  }
  return `/api/drive-action?action=GET_IMAGE&fileId=${encodeURIComponent(trimmed)}${download ? "&download=1" : ""}`;
}

function cacheBlobUrl(key: string, blobUrl: string): void {
  if (driveBlobUrlCache.size >= MAX_BLOB_CACHE_SIZE) {
    const oldestKey = driveBlobUrlCache.keys().next().value;
    if (oldestKey) {
      const oldestUrl = driveBlobUrlCache.get(oldestKey);
      driveBlobUrlCache.delete(oldestKey);
      if (oldestUrl) {
        try {
          URL.revokeObjectURL(oldestUrl);
        } catch {
          // ignore
        }
      }
    }
  }
  driveBlobUrlCache.set(key, blobUrl);
}

/**
 * Fetches a protected Drive file with Authorization Bearer header and returns
 * the raw Blob together with Content-Type and Content-Disposition filename.
 */
export async function fetchAuthenticatedDriveBlob(
  urlOrFileId: string,
  signal?: AbortSignal
): Promise<FetchedDriveBlob> {
  const extractedId =
    !isProtectedDriveUrl(urlOrFileId) && /^https?:\/\//i.test(urlOrFileId.trim())
      ? extractGoogleDriveFileId(urlOrFileId)
      : null;
  const targetUrl = normalizeDriveFetchUrl(extractedId || urlOrFileId, false);
  if (!targetUrl) {
    throw new Error("파일 주소가 비어 있습니다.");
  }

  const res = await fetchAuthenticatedApi(targetUrl, { method: "GET", signal });
  if (!res.ok) {
    const msg =
      res.status === 401
        ? "다시 로그인해 주세요"
        : res.status === 403
          ? "사용 권한이 없습니다"
          : `파일을 불러오지 못했습니다 (${res.status})`;
    throw new ApiAuthError(res.status, msg);
  }

  const contentType = (res.headers.get("content-type") || "").split(";")[0].trim();
  const fileName = parseContentDispositionFileName(res.headers.get("content-disposition"));
  const blob = await res.blob();
  return {
    blob,
    contentType: contentType || blob.type || "application/octet-stream",
    fileName,
  };
}

/**
 * Fetches a protected Drive file with Authorization header and returns a local blob URL.
 * Results are cached in memory (LRU-capped at 100 entries) for smooth image/preview rendering.
 */
export async function fetchDriveBlobUrl(urlOrFileId: string): Promise<string> {
  const targetUrl = normalizeDriveFetchUrl(urlOrFileId, false);
  if (!targetUrl) {
    throw new Error("파일 주소가 비어 있습니다.");
  }

  if (driveBlobUrlCache.has(targetUrl)) {
    const cached = driveBlobUrlCache.get(targetUrl)!;
    // Refresh insertion order
    driveBlobUrlCache.delete(targetUrl);
    driveBlobUrlCache.set(targetUrl, cached);
    return cached;
  }

  const inFlight = driveBlobInFlight.get(targetUrl);
  if (inFlight) return inFlight;

  const task = (async () => {
    try {
      const res = await fetchAuthenticatedApi(targetUrl, { method: "GET" });
      if (!res.ok) {
        const msg =
          res.status === 401
            ? "다시 로그인해 주세요"
            : res.status === 403
              ? "사용 권한이 없습니다"
              : `파일을 불러오지 못했습니다 (${res.status})`;
        throw new ApiAuthError(res.status, msg);
      }
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      cacheBlobUrl(targetUrl, blobUrl);
      return blobUrl;
    } finally {
      driveBlobInFlight.delete(targetUrl);
    }
  })();

  driveBlobInFlight.set(targetUrl, task);
  return task;
}

export interface OpenAuthenticatedDriveFileOptions {
  name?: string;
  mimeType?: string;
  subtitle?: string;
  downloadOnly?: boolean;
  allowDownload?: boolean;
}

/**
 * Opens a protected Drive file (or data:/blob: attachment) inside the app's
 * unified document preview modal using Bearer auth (never putting tokens in URLs).
 * External website links and Google Drive folder links remain opening in a new tab.
 */
export async function openAuthenticatedDriveFile(
  fileIdOrUrl?: string | null,
  fallbackUrl?: string | null,
  options?: OpenAuthenticatedDriveFileOptions
): Promise<void> {
  const raw = (fileIdOrUrl || "").trim();
  const fb = (fallbackUrl || "").trim();

  if (!raw && fb) {
    const fbDriveId = extractGoogleDriveFileId(fb);
    if (isProtectedDriveUrl(fb) || fbDriveId || fb.startsWith("data:") || fb.startsWith("blob:")) {
      openDocumentPreview({
        driveFileId: fbDriveId || undefined,
        url: fb,
        name: options?.name,
        mimeType: options?.mimeType,
        subtitle: options?.subtitle,
        downloadOnly: options?.downloadOnly,
        allowDownload: options?.allowDownload,
      });
      return;
    }
    window.open(fb, "_blank", "noopener,noreferrer");
    return;
  }
  if (!raw) return;

  // Google Drive folder/search links stay external new-tab links
  if (/drive\.google\.com\/drive\/(folders|u\/\d+\/folders|search)/i.test(raw)) {
    window.open(raw, "_blank", "noopener,noreferrer");
    return;
  }

  // Extract Drive file ID if raw is a Google Drive file URL or protected API URL
  const extractedDriveId = extractGoogleDriveFileId(raw);
  if (extractedDriveId || isProtectedDriveUrl(raw)) {
    openDocumentPreview({
      driveFileId: extractedDriveId || undefined,
      url: isProtectedDriveUrl(raw) ? raw : undefined,
      fallbackUrl: fb || undefined,
      name: options?.name,
      mimeType: options?.mimeType,
      subtitle: options?.subtitle,
      downloadOnly: options?.downloadOnly,
      allowDownload: options?.allowDownload,
    });
    return;
  }

  // Raw Drive file ID (no protocol, no leading slash)
  if (
    !raw.startsWith("http://") &&
    !raw.startsWith("https://") &&
    !raw.startsWith("data:") &&
    !raw.startsWith("blob:") &&
    !raw.startsWith("/")
  ) {
    openDocumentPreview({
      driveFileId: raw,
      fallbackUrl: fb || undefined,
      name: options?.name,
      mimeType: options?.mimeType,
      subtitle: options?.subtitle,
      downloadOnly: options?.downloadOnly,
      allowDownload: options?.allowDownload,
    });
    return;
  }

  // Local data: or blob: URLs open in the unified in-app modal
  if (raw.startsWith("data:") || raw.startsWith("blob:")) {
    openDocumentPreview({
      url: raw,
      fallbackUrl: fb || undefined,
      name: options?.name,
      mimeType: options?.mimeType,
      subtitle: options?.subtitle,
      downloadOnly: options?.downloadOnly,
      allowDownload: options?.allowDownload,
    });
    return;
  }

  // Direct previewable/downloadable file URLs (same-origin or explicit file name/extension)
  const looksLikeDocumentUrl =
    raw.startsWith("/") ||
    /\.(pdf|jpe?g|png|gif|webp|bmp|svg|docx?|xlsx?|pptx?|hwpx?|csv|zip)(\?.*)?$/i.test(raw) ||
    Boolean(options?.name);
  if (looksLikeDocumentUrl) {
    openDocumentPreview({
      url: raw,
      fallbackUrl: fb || undefined,
      name: options?.name,
      mimeType: options?.mimeType,
      subtitle: options?.subtitle,
      downloadOnly: options?.downloadOnly,
      allowDownload: options?.allowDownload,
    });
    return;
  }

  // External websites (e.g. job postings, external portals) keep opening in a new tab
  window.open(raw, "_blank", "noopener,noreferrer");
}

/**
 * Downloads a protected Drive file using Bearer auth and triggers a browser file download.
 */
export async function downloadAuthenticatedDriveFile(
  fileIdOrUrl?: string | null,
  fileName?: string | null,
  fallbackUrl?: string | null
): Promise<void> {
  const raw = (fileIdOrUrl || "").trim();
  const fb = (fallbackUrl || "").trim();

  if (!raw && fb) {
    if (isProtectedDriveUrl(fb)) {
      return downloadAuthenticatedDriveFile(fb, fileName);
    }
    window.open(fb, "_blank", "noopener,noreferrer");
    return;
  }
  if (!raw) return;

  if (
    (raw.startsWith("http://") || raw.startsWith("https://") || raw.startsWith("data:") || raw.startsWith("blob:")) &&
    !isProtectedDriveUrl(raw)
  ) {
    const link = document.createElement("a");
    link.href = raw;
    if (fileName) link.download = fileName;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    document.body.appendChild(link);
    link.click();
    link.remove();
    return;
  }

  const targetUrl = normalizeDriveFetchUrl(raw, true);
  const res = await fetchAuthenticatedApi(targetUrl, { method: "GET" });
  if (!res.ok) {
    const msg =
      res.status === 401
        ? "다시 로그인해 주세요"
        : res.status === 403
          ? "사용 권한이 없습니다"
          : `파일 다운로드에 실패했습니다 (${res.status})`;
    throw new ApiAuthError(res.status, msg);
  }

  let resolvedName = (fileName || "").trim();
  if (!resolvedName) {
    const disposition = res.headers.get("content-disposition") || "";
    const utf8Match = disposition.match(/filename\*=UTF-8''([^;]+)/i);
    const simpleMatch = disposition.match(/filename="?([^";]+)"?/i);
    if (utf8Match?.[1]) {
      try {
        resolvedName = decodeURIComponent(utf8Match[1]);
      } catch {
        resolvedName = utf8Match[1];
      }
    } else if (simpleMatch?.[1]) {
      resolvedName = simpleMatch[1];
    }
  }

  const blob = await res.blob();
  const blobUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = blobUrl;
  link.download = resolvedName || "download";
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => {
    try {
      URL.revokeObjectURL(blobUrl);
    } catch {
      // ignore
    }
  }, 10000);
}

/**
 * React hook that resolves a protected Drive URL into a Bearer-authenticated blob URL.
 * Non-protected URLs (data:, blob:, https:// external) are returned unchanged.
 */
export function useAuthenticatedDriveUrl(src?: string | null): {
  resolvedSrc: string | undefined;
  isLoading: boolean;
  error: Error | null;
} {
  const needsAuth = isProtectedDriveUrl(src);
  const [resolvedSrc, setResolvedSrc] = useState<string | undefined>(() => {
    if (!src) return undefined;
    if (!needsAuth) return src;
    const normalized = normalizeDriveFetchUrl(src, false);
    return driveBlobUrlCache.get(normalized);
  });
  const [isLoading, setIsLoading] = useState<boolean>(() => {
    if (!src || !needsAuth) return false;
    const normalized = normalizeDriveFetchUrl(src, false);
    return !driveBlobUrlCache.has(normalized);
  });
  const [error, setError] = useState<Error | null>(null);

  useEffect(() => {
    if (!src) {
      setResolvedSrc(undefined);
      setIsLoading(false);
      setError(null);
      return;
    }

    if (!isProtectedDriveUrl(src)) {
      setResolvedSrc(src);
      setIsLoading(false);
      setError(null);
      return;
    }

    const normalized = normalizeDriveFetchUrl(src, false);
    const cached = driveBlobUrlCache.get(normalized);
    if (cached) {
      setResolvedSrc(cached);
      setIsLoading(false);
      setError(null);
      return;
    }

    let cancelled = false;
    setIsLoading(true);
    setError(null);
    setResolvedSrc(undefined);

    fetchDriveBlobUrl(src)
      .then((blobUrl) => {
        if (!cancelled) {
          setResolvedSrc(blobUrl);
          setIsLoading(false);
        }
      })
      .catch((err: any) => {
        if (!cancelled) {
          setError(err instanceof Error ? err : new Error(String(err)));
          setIsLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [src]);

  return { resolvedSrc, isLoading, error };
}
