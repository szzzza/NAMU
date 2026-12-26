import type { IncomingMessage, ServerResponse } from "http";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { getAdminAuth, getAdminDb } from "../../server/firebaseAdmin.js";

const SUPER_ADMIN_EMAILS = new Set([
  "sangyeon.kor@gmail.com",
  "mp.sangyeon@gmail.com",
]);

const ALLOWED_STAFF_ROLES = new Set(["admin", "manager", "employee"]);
const BLOCKED_STATUSES = new Set(["disabled", "pending", "rejected", "inactive"]);

const GOOGLE_CERTS_URL =
  "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";

let cachedCerts: Record<string, string> | null = null;
let cachedCertsExpiresAt = 0;

function getProjectId(): string {
  try {
    const configPath = path.resolve(process.cwd(), "firebase-applet-config.json");
    if (fs.existsSync(configPath)) {
      const parsed = JSON.parse(fs.readFileSync(configPath, "utf-8"));
      if (parsed?.projectId) return String(parsed.projectId).trim();
    }
  } catch {
    // Fallback to env below
  }
  return (
    process.env.FIREBASE_PROJECT_ID ||
    process.env.VITE_FIREBASE_PROJECT_ID ||
    "gen-lang-client-0366722618"
  ).trim();
}

function sendJson(res: any, status: number, payload: Record<string, any>): void {
  if (typeof res?.status === "function" && typeof res?.json === "function") {
    res.status(status).json(payload);
    return;
  }
  res.statusCode = status;
  if (typeof res?.setHeader === "function") {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
  }
  res.end(JSON.stringify(payload));
}

function extractBearerToken(req: any): string | null {
  const rawHeader =
    req?.headers?.authorization || req?.headers?.Authorization || "";
  if (typeof rawHeader !== "string") return null;
  const match = rawHeader.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

function decodeBase64UrlToBuffer(segment: string): Buffer {
  const normalized = segment.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + "=".repeat(padLen), "base64");
}

function parseJsonSegment<T = Record<string, any>>(segment: string): T | null {
  try {
    return JSON.parse(decodeBase64UrlToBuffer(segment).toString("utf-8")) as T;
  } catch {
    return null;
  }
}

async function fetchGooglePublicCerts(
  forceRefresh = false
): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && cachedCerts && now < cachedCertsExpiresAt) {
    return cachedCerts;
  }
  const res = await fetch(GOOGLE_CERTS_URL);
  if (!res.ok) {
    throw new Error(`Failed to fetch Firebase public certs (${res.status})`);
  }
  const certs = (await res.json()) as Record<string, string>;
  const cacheControl = res.headers.get("cache-control") || "";
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? parseInt(maxAgeMatch[1], 10) : 3600;
  cachedCerts = certs;
  cachedCertsExpiresAt = now + Math.max(60, Math.min(maxAgeSec, 86400)) * 1000;
  return certs;
}

interface VerifiedCaller {
  uid: string;
  email: string;
  emailVerified: boolean;
  name: string;
  picture: string;
}

async function verifyIdTokenStrict(idToken: string): Promise<VerifiedCaller | null> {
  // 1. Prefer firebase-admin Auth verifyIdToken
  try {
    const adminAuth = getAdminAuth();
    if (adminAuth) {
      const decoded = await adminAuth.verifyIdToken(idToken);
      if (decoded?.uid) {
        return {
          uid: String(decoded.uid).trim(),
          email: typeof decoded.email === "string" ? decoded.email.trim().toLowerCase() : "",
          emailVerified: decoded.email_verified === true,
          name: typeof decoded.name === "string" ? decoded.name.trim() : "",
          picture: typeof decoded.picture === "string" ? decoded.picture.trim() : "",
        };
      }
    }
  } catch {
    // Fall back to direct RS256 verification against Google securetoken public certs
  }

  // 2. Fallback: direct RS256 verification against Firebase public certs (no IAM needed)
  try {
    const projectId = getProjectId();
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
      email?: string;
      email_verified?: boolean;
      name?: string;
      picture?: string;
    }>(payloadB64);

    if (!header || !payload) return null;
    if (header.alg !== "RS256" || typeof header.kid !== "string" || !header.kid) {
      return null;
    }

    const nowSec = Math.floor(Date.now() / 1000);
    if (typeof payload.exp !== "number" || payload.exp <= nowSec) return null;
    if (typeof payload.iat !== "number" || payload.iat > nowSec + 300) return null;
    if (payload.aud !== projectId) return null;
    if (payload.iss !== `https://securetoken.google.com/${projectId}`) return null;
    if (typeof payload.sub !== "string" || !payload.sub.trim() || payload.sub.length > 128) {
      return null;
    }

    let certs = await fetchGooglePublicCerts(false);
    let certPem = certs[header.kid];
    if (!certPem) {
      certs = await fetchGooglePublicCerts(true);
      certPem = certs[header.kid];
    }
    if (!certPem) return null;

    const verifier = crypto.createVerify("RSA-SHA256");
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    if (!verifier.verify(certPem, decodeBase64UrlToBuffer(signatureB64))) {
      return null;
    }

    return {
      uid: payload.sub.trim(),
      email: typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "",
      emailVerified: payload.email_verified === true,
      name: typeof payload.name === "string" ? payload.name.trim() : "",
      picture: typeof payload.picture === "string" ? payload.picture.trim() : "",
    };
  } catch {
    return null;
  }
}

function isApprovedAndActive(data: Record<string, any>): {
  ok: boolean;
  code?: "PENDING_APPROVAL" | "DISABLED" | "FORBIDDEN";
  message?: string;
} {
  const status =
    typeof data.status === "string" ? data.status.trim().toLowerCase() : "";
  const role =
    typeof data.role === "string" ? data.role.trim().toLowerCase() : "";

  if (status === "disabled") {
    return {
      ok: false,
      code: "DISABLED",
      message: "비활성화된 계정입니다. 관리자에게 문의하세요.",
    };
  }
  if (data.approved !== true || (status && BLOCKED_STATUSES.has(status))) {
    return {
      ok: false,
      code: "PENDING_APPROVAL",
      message: "승인 대기 중: 관리자의 승인이 필요한 계정입니다.",
    };
  }
  if (!ALLOWED_STAFF_ROLES.has(role)) {
    return {
      ok: false,
      code: "FORBIDDEN",
      message: "유효한 직원 권한이 설정되지 않았습니다. 관리자에게 문의하세요.",
    };
  }
  return { ok: true };
}

function sanitizeDisplayName(name: string, fallback: string): string {
  const trimmed = (name || "").trim();
  if (!trimmed) return fallback;
  return trimmed.slice(0, 100);
}

/**
 * Verifies a signed-in user's Firebase ID token and safely links an
 * admin-preregistered `users` placeholder document to `users/{uid}` using
 * a Firestore Admin SDK transaction.
 *
 * Never trusts role, permissions, approved, status, email, or uid from request body.
 */
export default async function claimStaffProfileHandler(
  req: IncomingMessage | any,
  res: ServerResponse | any
) {
  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method !== "POST") {
    sendJson(res, 405, {
      ok: false,
      code: "METHOD_NOT_ALLOWED",
      message: "POST 요청만 허용됩니다.",
    });
    return;
  }

  const idToken = extractBearerToken(req);
  if (!idToken) {
    sendJson(res, 401, {
      ok: false,
      code: "UNAUTHORIZED",
      message: "다시 로그인해 주세요.",
    });
    return;
  }

  const caller = await verifyIdTokenStrict(idToken);
  if (!caller) {
    sendJson(res, 401, {
      ok: false,
      code: "UNAUTHORIZED",
      message: "유효하지 않은 로그인 인증 정보입니다. 다시 로그인해 주세요.",
    });
    return;
  }

  if (!caller.email || !caller.emailVerified) {
    sendJson(res, 403, {
      ok: false,
      code: "EMAIL_NOT_VERIFIED",
      message: "이메일 인증이 완료된 구글 계정으로 로그인해 주세요.",
    });
    return;
  }

  const adminDb = getAdminDb();
  if (!adminDb) {
    sendJson(res, 503, {
      ok: false,
      code: "SERVICE_UNAVAILABLE",
      message: "직원 정보 확인 서버가 준비되지 않았습니다. 잠시 후 다시 시도해 주세요.",
    });
    return;
  }

  const usersCol = adminDb.collection("users");
  const uidRef = usersCol.doc(caller.uid);

  try {
    // 1. Existing uid document check
    const existingUidSnap = await uidRef.get();
    if (existingUidSnap.exists) {
      const existingData = existingUidSnap.data() || {};
      const statusCheck = isApprovedAndActive(existingData);
      if (!statusCheck.ok) {
        sendJson(res, 403, {
          ok: false,
          code: statusCheck.code,
          message: statusCheck.message,
        });
        return;
      }
      sendJson(res, 200, {
        ok: true,
        migrated: false,
        profile: { ...existingData, uid: caller.uid },
      });
      return;
    }

    // 2. Super admin bootstrap (strictly email_verified === true)
    if (SUPER_ADMIN_EMAILS.has(caller.email)) {
      const superProfile = {
        uid: caller.uid,
        email: caller.email,
        displayName: sanitizeDisplayName(caller.name, "최고관리자"),
        photoURL: caller.picture || "",
        role: "admin",
        status: "approved",
        approved: true,
        contact: "",
        address: "",
        permissions: { customers: "write", tasks: "write", sns: "write" },
      };

      const created = await adminDb.runTransaction(async (tx: any) => {
        const checkSnap = await tx.get(uidRef);
        if (checkSnap.exists) {
          return { ...checkSnap.data(), uid: caller.uid };
        }
        tx.set(uidRef, superProfile);
        return superProfile;
      });

      sendJson(res, 200, {
        ok: true,
        migrated: true,
        profile: created,
      });
      return;
    }

    // 3. Look up admin-preregistered staff document by verified lowercase email
    const matchingQuerySnap = await usersCol
      .where("email", "==", caller.email)
      .get();

    if (matchingQuerySnap.empty) {
      sendJson(res, 403, {
        ok: false,
        code: "NOT_REGISTERED",
        message:
          "관리자 설정에 등록되지 않은 이메일(아이디)입니다. 관리자에게 직원 등록을 요청하세요.",
      });
      return;
    }

    // Atomically migrate pre-registered placeholder doc -> users/{caller.uid}
    const candidateRefs = matchingQuerySnap.docs.map((d: any) => d.ref);

    const txResult = await adminDb.runTransaction(async (tx: any) => {
      const currentUidSnap = await tx.get(uidRef);
      if (currentUidSnap.exists) {
        const currentData = currentUidSnap.data() || {};
        const check = isApprovedAndActive(currentData);
        if (!check.ok) {
          return { error: check };
        }
        return { profile: { ...currentData, uid: caller.uid }, migrated: false };
      }

      const freshSnaps: any[] = [];
      for (const ref of candidateRefs) {
        const snap = await tx.get(ref);
        if (snap.exists) {
          const data = snap.data() || {};
          const docEmail =
            typeof data.email === "string" ? data.email.trim().toLowerCase() : "";
          if (docEmail === caller.email) {
            freshSnaps.push(snap);
          }
        }
      }

      if (freshSnaps.length === 0) {
        return {
          error: {
            code: "NOT_REGISTERED",
            message:
              "관리자 설정에 등록되지 않은 이메일(아이디)입니다. 관리자에게 직원 등록을 요청하세요.",
          },
        };
      }

      // Prefer a non-disabled approved placeholder doc if multiple exist
      const sourceSnap =
        freshSnaps.find((s) => isApprovedAndActive(s.data() || {}).ok) ||
        freshSnaps[0];
      const sourceData = sourceSnap.data() || {};

      const approvalCheck = isApprovedAndActive(sourceData);
      if (!approvalCheck.ok) {
        return { error: approvalCheck };
      }

      // Copy ONLY trusted admin-registered fields from the server-read document
      const newProfile: Record<string, any> = {
        ...sourceData,
        uid: caller.uid,
        email: caller.email,
        displayName: sanitizeDisplayName(
          sourceData.displayName || caller.name,
          "직원"
        ),
        photoURL: caller.picture || sourceData.photoURL || "",
        role: String(sourceData.role).trim().toLowerCase(),
        status: "approved",
        approved: true,
        isTestAccount: sourceData.isTestAccount === true,
      };

      tx.set(uidRef, newProfile);

      for (const snap of freshSnaps) {
        if (snap.id !== caller.uid) {
          tx.delete(snap.ref);
        }
      }

      return { profile: newProfile, migrated: true };
    });

    if (txResult?.error) {
      sendJson(res, 403, {
        ok: false,
        code: txResult.error.code || "FORBIDDEN",
        message: txResult.error.message || "접근 권한이 없습니다.",
      });
      return;
    }

    sendJson(res, 200, {
      ok: true,
      migrated: Boolean(txResult.migrated),
      profile: txResult.profile,
    });
  } catch (err: any) {
    console.error("[claim-staff-profile] Error:", err?.message || err);
    sendJson(res, 500, {
      ok: false,
      code: "INTERNAL_ERROR",
      message: "직원 계정을 확인하는 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.",
    });
  }
}
