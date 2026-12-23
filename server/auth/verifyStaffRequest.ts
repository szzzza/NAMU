import crypto from "crypto";
import fs from "fs";
import path from "path";

export interface StaffAuthSuccess {
  ok: true;
  uid: string;
  email: string;
  role: string;
}

export interface StaffAuthFailure {
  ok: false;
  status: 401 | 403;
  code: "UNAUTHORIZED" | "FORBIDDEN";
  message: string;
}

export type StaffAuthResult = StaffAuthSuccess | StaffAuthFailure;

const GOOGLE_CERTS_URL =
  "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";

const SUPER_ADMIN_EMAILS = new Set([
  "sangyeon.kor@gmail.com",
  "mp.sangyeon@gmail.com",
]);

const ALLOWED_STAFF_ROLES = new Set(["admin", "manager", "employee"]);
const BLOCKED_STATUSES = new Set(["disabled", "pending", "rejected", "inactive"]);

let cachedCerts: Record<string, string> | null = null;
let cachedCertsExpiresAt = 0;

interface FirebaseRuntimeConfig {
  projectId: string;
  databaseId: string;
}

let cachedFirebaseConfig: FirebaseRuntimeConfig | null = null;

function getFirebaseRuntimeConfig(): FirebaseRuntimeConfig {
  if (cachedFirebaseConfig) return cachedFirebaseConfig;

  let fileProjectId = "";
  let fileDatabaseId = "";
  try {
    const configPath = path.resolve(process.cwd(), "firebase-applet-config.json");
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, "utf-8"));
      fileProjectId = String(parsed?.projectId || "").trim();
      fileDatabaseId = String(parsed?.firestoreDatabaseId || "").trim();
    }
  } catch {
    // Fallback to env/defaults below
  }

  const projectId = (
    process.env.FIREBASE_PROJECT_ID ||
    process.env.VITE_FIREBASE_PROJECT_ID ||
    fileProjectId ||
    "gen-lang-client-0366722618"
  ).trim();

  const databaseId = (
    process.env.FIREBASE_DATABASE_ID ||
    process.env.VITE_FIREBASE_DATABASE_ID ||
    fileDatabaseId ||
    "(default)"
  ).trim();

  cachedFirebaseConfig = { projectId, databaseId };
  return cachedFirebaseConfig;
}

function decodeBase64UrlToBuffer(segment: string): Buffer {
  const normalized = segment.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + "=".repeat(padLen), "base64");
}

function parseJsonSegment<T = Record<string, any>>(segment: string): T | null {
  try {
    const text = decodeBase64UrlToBuffer(segment).toString("utf-8");
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

async function fetchGooglePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && cachedCerts && now < cachedCertsExpiresAt) {
    return cachedCerts;
  }

  const res = await fetch(GOOGLE_CERTS_URL);
  if (!res.ok) {
    throw new Error(`Failed to fetch Firebase public certificates (${res.status})`);
  }
  const certs = (await res.json()) as Record<string, string>;
  const cacheControl = res.headers.get("cache-control") || "";
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? parseInt(maxAgeMatch[1], 10) : 3600;

  cachedCerts = certs;
  cachedCertsExpiresAt = now + Math.max(60, Math.min(maxAgeSec, 86400)) * 1000;
  return certs;
}

async function verifyFirebaseIdToken(
  idToken: string,
  expectedProjectId: string
): Promise<{ uid: string; email: string; emailVerified: boolean } | null> {
  const parts = idToken.split(".");
  if (parts.length !== 3) return null;

  const [headerB64, payloadB64, signatureB64] = parts;
  const header = parseJsonSegment<{ alg?: string; kid?: string }>(headerB64);
  const payload = parseJsonSegment<{
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    auth_time?: number;
    email?: string;
    email_verified?: boolean;
  }>(payloadB64);

  if (!header || !payload) return null;
  if (header.alg !== "RS256" || typeof header.kid !== "string" || !header.kid) {
    return null;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== "number" || payload.exp <= nowSec) {
    return null;
  }
  if (typeof payload.iat !== "number" || payload.iat > nowSec + 300) {
    return null;
  }
  if (payload.aud !== expectedProjectId) {
    return null;
  }
  if (payload.iss !== `https://securetoken.google.com/${expectedProjectId}`) {
    return null;
  }
  if (typeof payload.sub !== "string" || payload.sub.trim().length === 0 || payload.sub.length > 128) {
    return null;
  }

  let certs = await fetchGooglePublicCerts(false);
  let certPem = certs[header.kid];
  if (!certPem) {
    certs = await fetchGooglePublicCerts(true);
    certPem = certs[header.kid];
  }
  if (!certPem) return null;

  const signatureBuf = decodeBase64UrlToBuffer(signatureB64);
  const signingInput = `${headerB64}.${payloadB64}`;

  const verifier = crypto.createVerify("RSA-SHA256");
  verifier.update(signingInput);
  verifier.end();

  const isSignatureValid = verifier.verify(certPem, signatureBuf);
  if (!isSignatureValid) return null;

  return {
    uid: payload.sub.trim(),
    email: typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "",
    emailVerified: payload.email_verified !== false,
  };
}

function readFirestoreField(fields: Record<string, any> | undefined, key: string): any {
  const val = fields?.[key];
  if (!val || typeof val !== "object") return undefined;
  if ("stringValue" in val) return val.stringValue;
  if ("booleanValue" in val) return val.booleanValue;
  if ("integerValue" in val) return Number(val.integerValue);
  if ("doubleValue" in val) return Number(val.doubleValue);
  if ("nullValue" in val) return null;
  return undefined;
}

async function fetchUserApprovalDoc(
  uid: string,
  idToken: string,
  projectId: string,
  databaseId: string
): Promise<{ exists: boolean; approved?: boolean; status?: string; role?: string } | "auth_failed"> {
  const dbSegment = encodeURIComponent(databaseId || "(default)");
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/${dbSegment}/documents/users/${encodeURIComponent(uid)}`;

  const res = await fetch(url, {
    method: "GET",
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });

  if (res.status === 404) {
    return { exists: false };
  }
  if (res.status === 401) {
    return "auth_failed";
  }
  if (!res.ok) {
    return { exists: false };
  }

  const docJson = (await res.json()) as { fields?: Record<string, any> };
  const fields = docJson?.fields || {};
  return {
    exists: true,
    approved: readFirestoreField(fields, "approved"),
    status: readFirestoreField(fields, "status"),
    role: readFirestoreField(fields, "role"),
  };
}

function extractBearerToken(req: any): string | null {
  const rawHeader =
    req?.headers?.authorization ||
    req?.headers?.Authorization ||
    "";
  if (typeof rawHeader !== "string") return null;
  const match = rawHeader.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

/**
 * Verifies that an incoming HTTP request carries a valid Firebase ID token
 * belonging to an approved staff member registered in Firestore `users/{uid}`.
 *
 * - Missing / invalid / expired token -> 401 ("다시 로그인해 주세요")
 * - Valid Google/Firebase login but unregistered, unapproved, disabled, or non-staff -> 403 ("사용 권한이 없습니다")
 */
export async function verifyStaffRequest(req: any): Promise<StaffAuthResult> {
  const idToken = extractBearerToken(req);
  if (!idToken) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      message: "다시 로그인해 주세요",
    };
  }

  const { projectId, databaseId } = getFirebaseRuntimeConfig();

  let verified: { uid: string; email: string; emailVerified: boolean } | null = null;
  try {
    verified = await verifyFirebaseIdToken(idToken, projectId);
  } catch {
    verified = null;
  }

  if (!verified) {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      message: "다시 로그인해 주세요",
    };
  }

  // Super admin accounts matching App.tsx access rules
  if (verified.email && SUPER_ADMIN_EMAILS.has(verified.email) && verified.emailVerified) {
    return {
      ok: true,
      uid: verified.uid,
      email: verified.email,
      role: "admin",
    };
  }

  let userDoc:
    | { exists: boolean; approved?: boolean; status?: string; role?: string }
    | "auth_failed";
  try {
    userDoc = await fetchUserApprovalDoc(verified.uid, idToken, projectId, databaseId);
  } catch {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      message: "사용 권한이 없습니다",
    };
  }

  if (userDoc === "auth_failed") {
    return {
      ok: false,
      status: 401,
      code: "UNAUTHORIZED",
      message: "다시 로그인해 주세요",
    };
  }

  if (!userDoc.exists) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      message: "사용 권한이 없습니다",
    };
  }

  const normalizedRole = typeof userDoc.role === "string" ? userDoc.role.trim().toLowerCase() : "";
  const normalizedStatus = typeof userDoc.status === "string" ? userDoc.status.trim().toLowerCase() : "";

  if (
    userDoc.approved === false ||
    (normalizedStatus && BLOCKED_STATUSES.has(normalizedStatus)) ||
    !ALLOWED_STAFF_ROLES.has(normalizedRole)
  ) {
    return {
      ok: false,
      status: 403,
      code: "FORBIDDEN",
      message: "사용 권한이 없습니다",
    };
  }

  return {
    ok: true,
    uid: verified.uid,
    email: verified.email,
    role: normalizedRole,
  };
}

export function sendStaffAuthError(res: any, authResult: StaffAuthFailure): void {
  const payload = {
    success: false,
    code: authResult.code,
    error: authResult.message,
    message: authResult.message,
  };
  if (typeof res?.status === "function" && typeof res?.json === "function") {
    res.status(authResult.status).json(payload);
    return;
  }
  if (res && typeof res.setHeader === "function") {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
  }
  res.statusCode = authResult.status;
  res.end(JSON.stringify(payload));
}

export function requireStaffRole(
  res: any,
  authResult: StaffAuthSuccess,
  allowedRoles: string[]
): boolean {
  const normalizedRole = (authResult.role || "").trim().toLowerCase();
  if (allowedRoles.map((r) => r.trim().toLowerCase()).includes(normalizedRole)) {
    return true;
  }
  sendStaffAuthError(res, {
    ok: false,
    status: 403,
    code: "FORBIDDEN",
    message: "관리자 권한이 필요합니다",
  });
  return false;
}

function timingSafeSecretEqual(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, "utf-8");
  const b = Buffer.from(expected, "utf-8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Authorizes automated cron triggers using CRON_SECRET (Bearer header or x-cron-secret),
 * or falls back to verifying an approved staff Firebase ID token.
 * Fails closed if CRON_SECRET is not configured and no valid staff token is provided.
 */
export async function verifyCronOrStaffRequest(
  req: any
): Promise<StaffAuthResult | { ok: true; uid: "cron"; email: "cron"; role: "cron" }> {
  const configuredSecret = (process.env.CRON_SECRET || "").trim();
  if (configuredSecret) {
    const bearerToken = extractBearerToken(req);
    const headerSecretRaw =
      req?.headers?.["x-cron-secret"] || req?.headers?.["X-Cron-Secret"] || "";
    const headerSecret = typeof headerSecretRaw === "string" ? headerSecretRaw.trim() : "";

    if (bearerToken && timingSafeSecretEqual(bearerToken, configuredSecret)) {
      return { ok: true, uid: "cron", email: "cron", role: "cron" };
    }
    if (headerSecret && timingSafeSecretEqual(headerSecret, configuredSecret)) {
      return { ok: true, uid: "cron", email: "cron", role: "cron" };
    }
  }
  return verifyStaffRequest(req);
}

