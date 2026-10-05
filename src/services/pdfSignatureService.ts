import { PDFDocument, PDFImage } from "pdf-lib";
import { doc, getDoc } from "firebase/firestore";
import { db } from "../firebase";
import { Customer, CustomerActiveSignature } from "../types";
import { PdfFieldMapping, PdfSignatureUsage } from "../types/pdfMapping";
import { getDriveFileStreamUrl } from "./googleApiService";

/**
 * Extracts raw signature token from the current URL if visiting a signature route.
 * Checks path, query parameters, hash fragments, and full URL string.
 */
export function extractSignatureToken(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const { pathname, search, hash, href } = window.location;

    // 1. Check query parameters (?signToken=..., ?token=..., ?t=..., ?rawToken=...)
    if (search) {
      const params = new URLSearchParams(search);
      const token =
        params.get("signToken") ||
        params.get("token") ||
        params.get("signatureToken") ||
        params.get("rawToken") ||
        params.get("t");
      if (token && token.trim().length >= 8) {
        return decodeURIComponent(token.trim());
      }
    }

    // 2. Check path segments (/sign/:token, /signature/:token)
    if (pathname) {
      const parts = pathname.split("/").filter(Boolean);
      for (let i = 0; i < parts.length; i++) {
        const seg = parts[i].toLowerCase();
        if ((seg === "sign" || seg === "signature") && parts[i + 1]) {
          const raw = parts[i + 1].split("?")[0].split("#")[0];
          if (raw && raw.trim().length >= 8) {
            return decodeURIComponent(raw.trim());
          }
        }
      }
    }

    // 3. Check hash (#/sign/:token, #sign/:token, #/sign?token=...)
    if (hash) {
      const cleanHash = hash.replace(/^#\/?/, "");
      if (cleanHash.includes("?")) {
        const hashQuery = cleanHash.split("?")[1];
        const hashParams = new URLSearchParams(hashQuery);
        const token =
          hashParams.get("signToken") ||
          hashParams.get("token") ||
          hashParams.get("signatureToken") ||
          hashParams.get("rawToken") ||
          hashParams.get("t");
        if (token && token.trim().length >= 8) {
          return decodeURIComponent(token.trim());
        }
      }
      const hashParts = cleanHash.split("?")[0].split("/").filter(Boolean);
      for (let i = 0; i < hashParts.length; i++) {
        const seg = hashParts[i].toLowerCase();
        if ((seg === "sign" || seg === "signature") && hashParts[i + 1]) {
          const raw = hashParts[i + 1];
          if (raw && raw.trim().length >= 8) {
            return decodeURIComponent(raw.trim());
          }
        }
      }
    }

    // 4. Regex fallback on entire href
    const match = href.match(/(?:sign|signature)[/=]([a-zA-Z0-9_-]{16,})/i);
    if (match && match[1]) {
      return decodeURIComponent(match[1]);
    }
  } catch (e) {
    console.warn("[extractSignatureToken] error:", e);
  }
  return null;
}

/**
 * Generates the public URL for mobile electronic signature.
 * 
 * Rules:
 * 1. Respects VITE_PUBLIC_APP_URL or APP_URL env variable if provided.
 * 2. If running in pure local dev (localhost/127.0.0.1), allows local origin.
 * 3. In AI Studio Preview (ais-dev-... / ais-pre-... / run.app) or production, uses official production URL:
 *    https://mp-namu.vercel.app/sign/{rawToken}
 *    (prevents Google IAP 403 authorization failures on mobile devices).
 */
export function getPublicSignatureUrl(rawToken: string): string {
  if (!rawToken) return "";

  const envPublicUrl = (
    (typeof import.meta !== "undefined" && import.meta.env?.VITE_PUBLIC_APP_URL) ||
    (typeof import.meta !== "undefined" && import.meta.env?.VITE_APP_URL) ||
    ""
  ).trim().replace(/\/+$/, "");

  if (envPublicUrl) {
    return `${envPublicUrl}/sign/${encodeURIComponent(rawToken)}`;
  }

  if (typeof window !== "undefined") {
    const hostname = window.location.hostname || "";
    // Local development only
    if (hostname === "localhost" || hostname === "127.0.0.1" || hostname.endsWith(".local")) {
      return `${window.location.origin}/sign/${encodeURIComponent(rawToken)}`;
    }
    // If already running on production domain (e.g. mp-namu.vercel.app or custom domain, not AI Studio preview)
    if (
      hostname.includes("vercel.app") ||
      (!hostname.includes("ais-dev") &&
        !hostname.includes("ais-pre") &&
        !hostname.includes("run.app") &&
        !hostname.includes("googleusercontent.com"))
    ) {
      return `${window.location.origin}/sign/${encodeURIComponent(rawToken)}`;
    }
  }

  // Fallback to official public production URL
  return `https://mp-namu.vercel.app/sign/${encodeURIComponent(rawToken)}`;
}

/**
 * Resolves active signature for a specific customer.
 * 
 * Strict Source of Truth rules:
 * 1. Checks customerId. If empty or invalid, returns null.
 * 2. Uses connected customer.activeSignature.
 * 3. Never searches task_files.
 * 4. Never falls back to another customer's signature.
 */
export async function resolveCustomerActiveSignature(
  customerId?: string,
  preloadedCustomers?: Customer[]
): Promise<CustomerActiveSignature | null> {
  if (!customerId) return null;

  // 1. Check preloaded state
  if (preloadedCustomers && preloadedCustomers.length > 0) {
    const found = preloadedCustomers.find((c) => c.id === customerId);
    if (found) {
      if (found.activeSignature && found.activeSignature.fileId) {
        return found.activeSignature;
      }
      return null;
    }
  }

  // 2. Direct single-doc read (O(1) cost, no collection scan)
  try {
    const snap = await getDoc(doc(db, "customers", customerId));
    if (!snap.exists()) return null;
    const data = snap.data();
    if (data?.activeSignature && data.activeSignature.fileId) {
      return data.activeSignature as CustomerActiveSignature;
    }
  } catch (err) {
    console.warn("[pdfSignatureService] Failed to load customer activeSignature:", err);
  }

  return null;
}

/**
 * Loads signature PNG bytes from Drive via the server stream endpoint.
 */
export async function fetchSignaturePngBytes(fileId: string): Promise<Uint8Array> {
  if (!fileId) throw new Error("Missing signature fileId");
  const url = getDriveFileStreamUrl(fileId, false);
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch signature image from Drive (${res.status})`);
  }
  const arrayBuffer = await res.arrayBuffer();
  return new Uint8Array(arrayBuffer);
}

/**
 * Loads signature PNG bytes and embeds it as a PDFImage into the target PDFDocument.
 */
export async function loadAndEmbedSignature(
  pdfDoc: PDFDocument,
  fileId: string
): Promise<PDFImage | null> {
  try {
    const pngBytes = await fetchSignaturePngBytes(fileId);
    const pdfImage = await pdfDoc.embedPng(pngBytes);
    return pdfImage;
  } catch (err) {
    console.warn("[pdfSignatureService] Failed to embed signature PNG into PDF:", err);
    return null;
  }
}

/**
 * Checks whether a template mapping configuration includes a customerSignature field.
 */
export function templateHasSignatureMapping(mappings: PdfFieldMapping[]): boolean {
  if (!mappings || !Array.isArray(mappings)) return false;
  return mappings.some(
    (m) =>
      m.enabled &&
      (m.bindingKey === "customerSignature" ||
        m.type === "image" ||
        m.type === "IMAGE" ||
        m.fieldKey === "customerSignature")
  );
}

/**
 * Creates signature usage metadata to attach to the generated PDF.
 * Ensures the signature version used at generation time is permanently recorded.
 */
export function createSignatureUsageMeta(params: {
  customerId: string;
  activeSignature: CustomerActiveSignature;
  templateId?: string;
  templateVersionId?: string;
}): PdfSignatureUsage {
  return {
    customerId: params.customerId,
    signatureFileId: params.activeSignature.fileId,
    signatureVersion: params.activeSignature.version,
    capturedAt: params.activeSignature.capturedAt || params.activeSignature.updatedAt,
    usedAt: new Date().toISOString(),
    templateId: params.templateId,
    templateVersionId: params.templateVersionId,
  };
}

/**
 * Injects customer signature into fieldValues if template contains customerSignature mapping.
 * Returns signature usage metadata if embedded, or null.
 */
export async function injectCustomerSignatureIfAvailable(params: {
  pdfDoc: PDFDocument;
  mappingFields: PdfFieldMapping[];
  fieldValues: Record<string, any>;
  customerId?: string;
  useSignature?: boolean;
  preloadedCustomers?: Customer[];
  templateId?: string;
  templateVersionId?: string;
}): Promise<{
  hasSignatureField: boolean;
  activeSignature: CustomerActiveSignature | null;
  signatureUsage: PdfSignatureUsage | null;
}> {
  const {
    pdfDoc,
    mappingFields,
    fieldValues,
    customerId,
    useSignature = true,
    preloadedCustomers,
    templateId,
    templateVersionId,
  } = params;

  const hasSignatureField = templateHasSignatureMapping(mappingFields);
  if (!hasSignatureField) {
    return { hasSignatureField: false, activeSignature: null, signatureUsage: null };
  }

  if (!customerId) {
    fieldValues["customerSignature"] = null;
    return { hasSignatureField: true, activeSignature: null, signatureUsage: null };
  }

  const activeSignature = await resolveCustomerActiveSignature(customerId, preloadedCustomers);
  if (!activeSignature || !activeSignature.fileId || !useSignature) {
    fieldValues["customerSignature"] = null;
    return { hasSignatureField: true, activeSignature, signatureUsage: null };
  }

  try {
    const pdfImage = await loadAndEmbedSignature(pdfDoc, activeSignature.fileId);
    if (pdfImage) {
      fieldValues["customerSignature"] = pdfImage;
      const signatureUsage = createSignatureUsageMeta({
        customerId,
        activeSignature,
        templateId,
        templateVersionId,
      });
      return { hasSignatureField: true, activeSignature, signatureUsage };
    }
  } catch (err) {
    console.warn("[pdfSignatureService] Failed to inject signature:", err);
  }

  fieldValues["customerSignature"] = null;
  return { hasSignatureField: true, activeSignature, signatureUsage: null };
}
