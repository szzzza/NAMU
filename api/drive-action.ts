import type { IncomingMessage, ServerResponse } from "http";
import path from "path";
import fs from "fs";
import { Readable } from "stream";
import crypto from "crypto";
import { verifyStaffRequest, requireStaffRole, sendStaffAuthError, type StaffAuthSuccess } from "../server/auth/verifyStaffRequest.js";
import { loadServerPermissionContext, requireAnyPermission, type ServerPermissionContext } from "../server/auth/permissionEvaluator.js";

const cleanEnv = (val?: string) =>
  val?.trim().replace(/^"|"$/g, "").replace(/^'|'$/g, "");

function getOAuth2Client(googleObj: any) {
  const adminClientId =
    cleanEnv(process.env.ADMIN_GOOGLE_CLIENT_ID) ||
    cleanEnv(process.env.GOOGLE_ADMIN_CLIENT_ID);
  const adminClientSecret =
    cleanEnv(process.env.ADMIN_GOOGLE_CLIENT_SECRET) ||
    cleanEnv(process.env.GOOGLE_ADMIN_CLIENT_SECRET);
  const adminRefreshToken =
    cleanEnv(process.env.ADMIN_GOOGLE_REFRESH_TOKEN) ||
    cleanEnv(process.env.GOOGLE_ADMIN_REFRESH_TOKEN);

  if (!adminClientId || !adminClientSecret || !adminRefreshToken) {
    return null;
  }
  const client = new googleObj.auth.OAuth2(
    adminClientId,
    adminClientSecret,
    cleanEnv(process.env.APP_URL) || "https://developers.google.com/oauthplayground"
  );
  client.setCredentials({ refresh_token: adminRefreshToken });
  return client;
}

let cachedAdminApp: any = null;
let cachedAdminDb: any = null;

function isGcpMetadataEnvironment(): boolean {
  return !!(
    process.env.K_SERVICE ||
    process.env.FUNCTION_TARGET ||
    process.env.GAE_SERVICE ||
    process.env.CLOUD_RUN_JOB ||
    process.env.GOOGLE_CLOUD_PROJECT
  );
}

function isVercelOrExternalProduction(): boolean {
  if (process.env.VERCEL === "1" || process.env.VERCEL_ENV || process.env.NOW_REGION) {
    return true;
  }
  if (process.env.NODE_ENV === "production" && !isGcpMetadataEnvironment()) {
    return true;
  }
  return false;
}

function parseServiceAccount(raw: string): any {
  let text = raw.trim();
  if (!text.startsWith("{") && text.length > 50) {
    try {
      const decoded = Buffer.from(text, "base64").toString("utf8");
      if (decoded.trim().startsWith("{")) {
        text = decoded.trim();
      }
    } catch {}
  }
  const sa = JSON.parse(text);
  if (sa.private_key && typeof sa.private_key === "string") {
    sa.private_key = sa.private_key.replace(/\\n/g, "\n");
  }
  return sa;
}

function getFirebaseAdminDiagnostics(): Record<string, any> {
  const saKeyEnv =
    process.env.FIREBASE_SERVICE_ACCOUNT_KEY ||
    process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON;
  const saPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  const localSaPath = path.join(process.cwd(), "service-account.json");

  const hasKeyEnv = !!saKeyEnv;
  const hasSaPath = !!(saPath && fs.existsSync(saPath));
  const hasLocalSaPath = fs.existsSync(localSaPath);

  let isBase64 = false;
  let jsonParseSuccess = false;
  let hasProjectId = false;
  let projectId: string | null = null;
  let hasClientEmail = false;
  let clientEmail: string | null = null;
  let hasPrivateKey = false;
  let privateKeyValidHeader = false;

  if (saKeyEnv) {
    const trimmed = saKeyEnv.trim();
    if (!trimmed.startsWith("{") && trimmed.length > 50) {
      isBase64 = true;
    }
    try {
      const sa = parseServiceAccount(saKeyEnv);
      jsonParseSuccess = true;
      hasProjectId = !!sa.project_id;
      projectId = sa.project_id || null;
      hasClientEmail = !!sa.client_email;
      clientEmail = sa.client_email || null;
      hasPrivateKey = !!sa.private_key;
      if (typeof sa.private_key === "string") {
        privateKeyValidHeader =
          sa.private_key.trim().startsWith("-----BEGIN PRIVATE KEY-----") ||
          sa.private_key.includes("-----BEGIN PRIVATE KEY-----");
      }
    } catch {
      jsonParseSuccess = false;
    }
  }

  return {
    isVercel: isVercelOrExternalProduction(),
    isGcp: isGcpMetadataEnvironment(),
    hasKeyEnv,
    isBase64,
    jsonParseSuccess,
    hasSaPath,
    hasLocalSaPath,
    hasProjectId,
    projectId,
    hasClientEmail,
    clientEmail,
    hasPrivateKey,
    privateKeyValidHeader,
    cachedAppReady: !!cachedAdminApp,
    cachedDbReady: !!cachedAdminDb,
  };
}

async function getLocalAdminApp(): Promise<any> {
  if (cachedAdminApp) return cachedAdminApp;

  const adminApp = await import("firebase-admin/app");
  if (adminApp.getApps().length > 0) {
    cachedAdminApp = adminApp.getApps()[0];
    return cachedAdminApp;
  }

  let config: any = {};
  const configPath = path.join(process.cwd(), "firebase-applet-config.json");
  if (fs.existsSync(configPath)) {
    try {
      config = JSON.parse(fs.readFileSync(configPath, "utf8"));
    } catch {}
  }

  const saKeyEnv =
    process.env.FIREBASE_SERVICE_ACCOUNT_KEY ||
    process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON;
  const saPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  const localSaPath = path.join(process.cwd(), "service-account.json");
  const backendProjectId = process.env.FIREBASE_PROJECT_ID || config?.projectId;

  let serviceAccount: any = null;

  if (saKeyEnv) {
    try {
      serviceAccount = parseServiceAccount(saKeyEnv);
    } catch (err: any) {
      const e: any = new Error(`Failed to parse FIREBASE_SERVICE_ACCOUNT_KEY JSON: ${err?.message || err}`);
      e.errorCode = "FIREBASE_ADMIN_CONFIG_INVALID";
      throw e;
    }

    if (!serviceAccount || typeof serviceAccount !== "object") {
      const e: any = new Error("FIREBASE_SERVICE_ACCOUNT_KEY is not a valid JSON object.");
      e.errorCode = "FIREBASE_ADMIN_CONFIG_INVALID";
      throw e;
    }

    if (!serviceAccount.client_email) {
      const e: any = new Error("FIREBASE_SERVICE_ACCOUNT_KEY is missing 'client_email'.");
      e.errorCode = "FIREBASE_ADMIN_CONFIG_INVALID";
      throw e;
    }

    if (!serviceAccount.private_key) {
      const e: any = new Error("FIREBASE_SERVICE_ACCOUNT_KEY is missing 'private_key'.");
      e.errorCode = "FIREBASE_ADMIN_CONFIG_INVALID";
      throw e;
    }

    if (
      typeof serviceAccount.private_key !== "string" ||
      !serviceAccount.private_key.includes("-----BEGIN PRIVATE KEY-----")
    ) {
      const e: any = new Error(
        "FIREBASE_SERVICE_ACCOUNT_KEY private_key is malformed (must contain '-----BEGIN PRIVATE KEY-----')."
      );
      e.errorCode = "FIREBASE_ADMIN_CONFIG_INVALID";
      throw e;
    }
  } else if (saPath && fs.existsSync(saPath)) {
    try {
      serviceAccount = parseServiceAccount(fs.readFileSync(saPath, "utf8"));
    } catch (err: any) {
      const e: any = new Error(`Failed to read GOOGLE_APPLICATION_CREDENTIALS file: ${err?.message || err}`);
      e.errorCode = "FIREBASE_ADMIN_CONFIG_INVALID";
      throw e;
    }
  } else if (fs.existsSync(localSaPath)) {
    try {
      serviceAccount = parseServiceAccount(fs.readFileSync(localSaPath, "utf8"));
    } catch (err: any) {
      const e: any = new Error(`Failed to read local service-account.json: ${err?.message || err}`);
      e.errorCode = "FIREBASE_ADMIN_CONFIG_INVALID";
      throw e;
    }
  }

  if (serviceAccount) {
    try {
      cachedAdminApp = adminApp.initializeApp({
        credential: adminApp.cert(serviceAccount),
        projectId: backendProjectId || serviceAccount.project_id,
        storageBucket: config?.storageBucket,
      });
      return cachedAdminApp;
    } catch (initErr: any) {
      const e: any = new Error(`Firebase Admin SDK initializeApp failed: ${initErr?.message || initErr}`);
      e.errorCode = "FIREBASE_ADMIN_INIT_FAILED";
      throw e;
    }
  }

  // If no service account credential provided:
  if (isVercelOrExternalProduction()) {
    const e: any = new Error(
      "FIREBASE_SERVICE_ACCOUNT_KEY is not configured in Vercel environment variables. Please add FIREBASE_SERVICE_ACCOUNT_KEY with your Firebase Service Account JSON."
    );
    e.errorCode = "FIREBASE_ADMIN_CONFIG_MISSING";
    throw e;
  }

  // Allowed ONLY in Google Cloud / AI Studio dev container where GCP metadata service provides ADC
  try {
    if (backendProjectId) {
      cachedAdminApp = adminApp.initializeApp({
        projectId: backendProjectId,
        storageBucket: config?.storageBucket,
      });
    } else {
      cachedAdminApp = adminApp.initializeApp();
    }
  } catch (adcErr: any) {
    const e: any = new Error(`Firebase Admin ADC initialization failed: ${adcErr?.message || adcErr}`);
    e.errorCode = "FIREBASE_ADMIN_INIT_FAILED";
    throw e;
  }

  return cachedAdminApp;
}

async function getLocalAdminDb(): Promise<any> {
  if (cachedAdminDb) return cachedAdminDb;

  const app = await getLocalAdminApp();
  if (!app) return null;

  const adminFirestore = await import("firebase-admin/firestore");

  let config: any = {};
  const configPath = path.join(process.cwd(), "firebase-applet-config.json");
  if (fs.existsSync(configPath)) {
    try {
      config = JSON.parse(fs.readFileSync(configPath, "utf8"));
    } catch {}
  }

  const backendDbId = process.env.FIREBASE_DATABASE_ID || config?.firestoreDatabaseId;
  try {
    if (backendDbId) {
      cachedAdminDb = adminFirestore.getFirestore(app, backendDbId);
    } else {
      cachedAdminDb = adminFirestore.getFirestore(app);
    }
  } catch (fsErr: any) {
    const e: any = new Error(`Firestore initialization failed: ${fsErr?.message || fsErr}`);
    e.errorCode = "FIREBASE_ADMIN_INIT_FAILED";
    throw e;
  }
  return cachedAdminDb;
}

async function getOrCreateFolder(drive: any, parentId: string | null, name: string): Promise<string> {
  const safeName = name.replace(/'/g, "\\'");
  const q = parentId
    ? `mimeType='application/vnd.google-apps.folder' and name='${safeName}' and '${parentId}' in parents and trashed=false`
    : `mimeType='application/vnd.google-apps.folder' and name='${safeName}' and trashed=false`;

  const res = await drive.files.list({
    q,
    fields: "files(id, name)",
    pageSize: 10,
    includeItemsFromAllDrives: true,
    supportsAllDrives: true,
    corpora: "allDrives",
  });

  if (res.data.files && res.data.files.length > 0) {
    return res.data.files[0].id;
  }

  const createParams: any = {
    requestBody: {
      name,
      mimeType: "application/vnd.google-apps.folder",
      parents: parentId ? [parentId] : undefined,
    },
    fields: "id",
    supportsAllDrives: true,
  };

  const createRes = await drive.files.create(createParams);
  return createRes.data.id;
}

async function ensureCustomerSignatureFolder(
  drive: any,
  customerName: string,
  customerDriveFolderId?: string | null
): Promise<string> {
  const rootId = await getOrCreateFolder(drive, null, "NAMU_Uploads");
  const customerDocsId = await getOrCreateFolder(drive, rootId, "고객문서");

  let custFolderId = customerDriveFolderId;
  if (!custFolderId) {
    custFolderId = await getOrCreateFolder(drive, customerDocsId, customerName || "고객");
  }
  const commonFolderId = await getOrCreateFolder(drive, custFolderId, "공통서류");
  const signatureFolderId = await getOrCreateFolder(drive, commonFolderId, "전자서명");
  return signatureFolderId;
}

async function parseBody(req: IncomingMessage): Promise<any> {
  if ((req as any).body && typeof (req as any).body === "object") {
    return (req as any).body;
  }
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => {
      body += chunk;
    });
    req.on("end", () => {
      if (!body.trim()) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(body));
      } catch (err) {
        reject(new Error("Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");

  // Strict CORS Handling for Staff App & Customer Signature App
  const origin = req.headers.origin || "";
  const configuredSignOrigin = (cleanEnv(process.env.SIGNATURE_PUBLIC_URL) || cleanEnv(process.env.VITE_SIGNATURE_PUBLIC_URL) || "https://sign-7k2m9x.vercel.app").replace(/\/+$/, "");
  const staffOrigin = (cleanEnv(process.env.APP_URL) || cleanEnv(process.env.VITE_PUBLIC_APP_URL) || "https://mp-namu.vercel.app").replace(/\/+$/, "");

  const allowedOrigins = [
    configuredSignOrigin,
    "https://sign-7k2m9x.vercel.app",
    staffOrigin,
    "https://mp-namu.vercel.app",
    "http://localhost:3000",
    "http://localhost:5173",
    "http://127.0.0.1:3000",
    "http://127.0.0.1:5173",
  ];

  if (origin && allowedOrigins.includes(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Credentials", "true");
  } else if (!origin) {
    res.setHeader("Access-Control-Allow-Origin", configuredSignOrigin);
  } else {
    res.setHeader("Access-Control-Allow-Origin", configuredSignOrigin);
  }

  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS, DELETE");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Requested-With");

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }

  try {
    const urlObj = new URL(req.url || "", "http://localhost");
    const contentTypeHeader = String(req.headers["content-type"] || "").toLowerCase();
    const isMultipartPost =
      req.method === "POST" && contentTypeHeader.includes("multipart/form-data");
    let body: any = {};
    if (req.method === "POST" && !isMultipartPost) {
      body = await parseBody(req);
    }

    const rawPathname = String((req as any).originalUrl || req.url || "").split("?")[0];
    const explicitAction = String(body.action || urlObj.searchParams.get("action") || "").trim().toUpperCase();

    const isFileStreamReq =
      (req.method === "GET" &&
        (rawPathname.startsWith("/api/drive-image") ||
          rawPathname.startsWith("/api/drive-file") ||
          rawPathname.startsWith("/api/drive-download"))) ||
      ["GET_IMAGE", "GET_FILE", "VIEW_FILE", "DOWNLOAD"].includes(explicitAction);

    const action =
      explicitAction ||
      (isFileStreamReq
        ? rawPathname.startsWith("/api/drive-download")
          ? "DOWNLOAD"
          : "GET_FILE"
        : "");

    const { google } = await import("googleapis");
    const client = getOAuth2Client(google);

    // Legacy URL-based or query-based action fallback ONLY if action is not provided
    const resolvedAction = action || (
      isFileStreamReq
        ? rawPathname.startsWith("/api/drive-download")
          ? "DOWNLOAD"
          : "GET_FILE"
        : rawPathname.includes("/api/drive-root-folder") && req.method === "DELETE"
        ? "DELETE_ROOT_FOLDER"
        : rawPathname.includes("/api/rename-drive-folder")
        ? "RENAME_FOLDER"
        : rawPathname.includes("/api/rename-drive-file")
        ? "RENAME_FILE"
        : rawPathname.includes("/api/cleanup-markdown-images")
        ? "CLEANUP_MARKDOWN_IMAGES"
        : rawPathname.includes("move-drive-file")
        ? "MOVE_FILE"
        : rawPathname.includes("drive-upload-session") || rawPathname.includes("drive-upload")
        ? "UPLOAD_SESSION"
        : rawPathname.includes("templates")
        ? "GET_TEMPLATES"
        : req.method === "DELETE" && rawPathname.includes("/api/drive-file/")
        ? "DELETE_FILE"
        : req.method === "DELETE" && rawPathname.includes("/api/drive-folder/")
        ? "DELETE_FOLDER"
        : (req.method === "GET" || req.method === "POST") && (urlObj.searchParams.get("folderId") || rawPathname.includes("/api/drive-list-folder"))
        ? "LIST_FOLDER"
        : rawPathname.includes("/api/drive-trash")
        ? "TRASH"
        : req.method === "GET"
        ? "STATUS"
        : ""
    );

    // Public customer signature endpoints ONLY: validated strictly by unexpired signature token below
    const isPublicSignatureAction =
      resolvedAction === "GET_SIGNATURE_TOKEN" || resolvedAction === "SUBMIT_SIGNATURE";

    let staffAuth: StaffAuthSuccess | null = null;
    let staffPermCtx: ServerPermissionContext | null = null;
    if (!isPublicSignatureAction) {
      const existingAuth = (req as any).staffAuth as StaffAuthSuccess | undefined;
      const authResult = existingAuth?.ok ? existingAuth : await verifyStaffRequest(req);
      if (!authResult.ok) {
        sendStaffAuthError(res, authResult);
        return;
      }
      staffAuth = authResult;
      const needsGranularPerm = [
        "CREATE_SIGNATURE_TOKEN",
        "MOVE_FILE",
        "DELETE_FILE",
        "DELETE_FOLDER",
        "TRASH",
        "UPLOAD_SESSION",
        "SHARE_FILE",
        "ENSURE_PERMISSIONS",
        "RENAME_FILE",
        "RENAME_FOLDER",
        "CLEANUP_MARKDOWN_IMAGES",
      ].includes(resolvedAction);
      if (needsGranularPerm) {
        staffPermCtx = await loadServerPermissionContext(req, staffAuth);
      }
    }

    // 1. STATUS
    if (resolvedAction === "STATUS") {
      if (!client) {
        res.statusCode = 200;
        res.end(JSON.stringify({ connected: false, reason: "credentials_missing" }));
        return;
      }
      try {
        const token = await client.getAccessToken();
        res.statusCode = 200;
        res.end(JSON.stringify({ connected: !!token.token }));
      } catch (e: any) {
        console.warn("[drive-action] Drive status check failed:", e?.message);
        res.statusCode = 200;
        res.end(JSON.stringify({ connected: false, error: e?.message }));
      }
      return;
    }

    // 1.1 CREATE_SIGNATURE_TOKEN
    else if (resolvedAction === "CREATE_SIGNATURE_TOKEN") {
      if (
        staffPermCtx &&
        !requireAnyPermission(
          res,
          staffPermCtx,
          [
            { menu: "customer-list", action: "edit" },
            { menu: "task-list", action: "edit" },
            { menu: "customer-list", action: "create" },
          ],
          "전자서명 요청 권한이 없습니다."
        )
      ) {
        return;
      }
      const { customerId, customerName } = body;
      if (!customerId) {
        res.statusCode = 400;
        res.end(
          JSON.stringify({
            success: false,
            errorCode: "INVALID_REQUEST",
            message: "Missing customerId",
            error: "[INVALID_REQUEST] Missing customerId",
          })
        );
        return;
      }

      const diag = getFirebaseAdminDiagnostics();
      console.log("[drive-action] CREATE_SIGNATURE_TOKEN initiated:", {
        action: "CREATE_SIGNATURE_TOKEN",
        customerId,
        hasCustomerName: !!customerName,
        isVercel: diag.isVercel,
        isGcp: diag.isGcp,
        hasKeyEnv: diag.hasKeyEnv,
        isBase64: diag.isBase64,
        jsonParseSuccess: diag.jsonParseSuccess,
        hasProjectId: diag.hasProjectId,
        projectId: diag.projectId,
        hasClientEmail: diag.hasClientEmail,
        hasPrivateKey: diag.hasPrivateKey,
        privateKeyValidHeader: diag.privateKeyValidHeader,
      });

      // Generate 64-char hex cryptographically random token (256-bit entropy)
      const rawToken = crypto.randomBytes(32).toString("hex");
      const tokenHash = crypto.createHash("sha256").update(rawToken).digest("hex");
      const now = Date.now();
      const expiresAt = now + 15 * 60 * 1000; // 15 mins

      let db: any = null;
      try {
        db = await getLocalAdminDb();
        console.log("[drive-action] CREATE_SIGNATURE_TOKEN getLocalAdminDb success:", {
          hasDb: !!db,
        });
      } catch (err: any) {
        const errorCode = err?.errorCode || "FIREBASE_ADMIN_INIT_FAILED";
        const message = err?.message || "Firebase Admin initialization failed.";
        console.error("[drive-action] CREATE_SIGNATURE_TOKEN Admin DB error:", {
          errorCode,
          name: err?.name,
          code: err?.code,
          message,
        });
        res.statusCode = 500;
        res.end(
          JSON.stringify({
            success: false,
            errorCode,
            message,
            error: `[${errorCode}] ${message}`,
          })
        );
        return;
      }

      if (!db) {
        const errorCode = "FIREBASE_ADMIN_CONFIG_MISSING";
        const message = "Firestore DB instance could not be initialized.";
        console.error("[drive-action] CREATE_SIGNATURE_TOKEN: DB instance is null");
        res.statusCode = 500;
        res.end(
          JSON.stringify({
            success: false,
            errorCode,
            message,
            error: `[${errorCode}] ${message}`,
          })
        );
        return;
      }

      const tokenData = {
        tokenHash,
        customerId,
        customerName: customerName || "고객",
        createdAt: new Date().toISOString(),
        expiresAt,
        usedAt: null,
        status: "PENDING",
      };

      // Store in DB indexed by tokenHash (raw token never stored)
      try {
        await db.collection("signature_tokens").doc(tokenHash).set(tokenData);
        console.log("[drive-action] CREATE_SIGNATURE_TOKEN Firestore write success:", {
          tokenDocId: tokenHash,
          expiresAt,
        });
      } catch (writeErr: any) {
        const msg = (writeErr?.message || "").toLowerCase();
        const isPermDenied =
          writeErr?.code === 7 ||
          writeErr?.code === "PERMISSION_DENIED" ||
          msg.includes("permission-denied") ||
          msg.includes("permission_denied") ||
          msg.includes("insufficient permissions");
        const errorCode = isPermDenied ? "FIRESTORE_PERMISSION_DENIED" : "SIGNATURE_TOKEN_WRITE_FAILED";
        const message = writeErr?.message || "Failed to write signature token to Firestore.";
        console.error("[drive-action] CREATE_SIGNATURE_TOKEN Firestore write error:", {
          errorCode,
          name: writeErr?.name,
          code: writeErr?.code,
          message,
        });
        res.statusCode = 500;
        res.end(
          JSON.stringify({
            success: false,
            errorCode,
            message,
            error: `[${errorCode}] ${message}`,
          })
        );
        return;
      }

      res.statusCode = 200;
      res.end(
        JSON.stringify({
          success: true,
          token: rawToken,
          tokenDocId: tokenHash,
          expiresAt,
          status: "PENDING",
        })
      );
      return;
    }

    // 1.2 GET_SIGNATURE_TOKEN
    else if (resolvedAction === "GET_SIGNATURE_TOKEN") {
      const rawToken = body.token || urlObj.searchParams.get("token");
      const token = typeof rawToken === "string" ? rawToken.trim() : "";
      if (!token || token.length > 256) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: "Missing or invalid token" }));
        return;
      }

      let db: any = null;
      try {
        db = await getLocalAdminDb();
      } catch (err: any) {
        console.error("[drive-action] Firebase Admin DB init error:", err?.message || err);
        res.statusCode = 500;
        res.end(JSON.stringify({ error: err?.message || "FIREBASE_SERVICE_ACCOUNT_KEY is not configured" }));
        return;
      }
      if (!db) {
        res.statusCode = 500;
        res.end(JSON.stringify({ error: "FIREBASE_SERVICE_ACCOUNT_KEY is not configured" }));
        return;
      }

      const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
      let docRef = db.collection("signature_tokens").doc(tokenHash);
      let docSnap = await docRef.get();
      if (!docSnap.exists) {
        // Fallback for legacy unhashed tokens
        docRef = db.collection("signature_tokens").doc(token);
        docSnap = await docRef.get();
      }

      if (!docSnap.exists) {
        res.statusCode = 404;
        res.end(JSON.stringify({ error: "Token not found", status: "NOT_FOUND" }));
        return;
      }

      const data = docSnap.data();
      const now = Date.now();

      if (data.customerId) {
        const custRef = db.collection("customers").doc(data.customerId);
        const custSnap = await custRef.get();
        if (!custSnap.exists) {
          res.statusCode = 404;
          res.end(JSON.stringify({ error: "Customer not found", status: "NOT_FOUND" }));
          return;
        }
      }

      if (data.status === "PENDING" && now > data.expiresAt) {
        await docRef.update({
          status: "EXPIRED",
        });
        res.statusCode = 200;
        res.end(
          JSON.stringify({
            status: "EXPIRED",
            customerName: data.customerName,
            expiresAt: data.expiresAt,
          })
        );
        return;
      }

      res.statusCode = 200;
      res.end(
        JSON.stringify({
          status: data.status,
          customerName: data.customerName,
          expiresAt: data.expiresAt,
          fileId: data.fileId || null,
          fileName: data.fileName || null,
          version: data.version || null,
        })
      );
      return;
    }

    if (!client) {
      res.statusCode = 500;
      res.end(
        JSON.stringify({
          error: "Admin Google Drive credentials are not fully configured in environment variables.",
        })
      );
      return;
    }

    const drive = google.drive({ version: "v3", auth: client });

    // 0. File & Image Stream Proxy (GET_FILE, GET_IMAGE, VIEW_FILE, DOWNLOAD)
    if (["GET_FILE", "GET_IMAGE", "VIEW_FILE", "DOWNLOAD"].includes(resolvedAction)) {
      const fileId =
        body.fileId ||
        urlObj.searchParams.get("fileId") ||
        (rawPathname.match(/\/api\/drive-(?:image|file|download)\/([^?]+)/)?.[1] ?? "");

      if (!fileId || typeof fileId !== "string" || !fileId.trim() || fileId.includes("/")) {
        res.statusCode = 400;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.end(JSON.stringify({ error: "Missing or invalid fileId" }));
        return;
      }

      try {
        const meta = await drive.files.get({
          fileId,
          fields: "name, mimeType",
        });
        const fileName = meta.data.name || "file";
        const mimeType = meta.data.mimeType || "application/octet-stream";

        const response = await drive.files.get(
          { fileId, alt: "media" },
          { responseType: "stream" }
        );

        const isForceDownload =
          urlObj.searchParams.get("download") === "1" ||
          urlObj.searchParams.get("download") === "true" ||
          body.download === true ||
          resolvedAction === "DOWNLOAD" ||
          req.url?.includes("/api/drive-download/");

        const isImageView = !isForceDownload && mimeType.startsWith("image/");

        res.statusCode = 200;
        res.setHeader("Content-Type", mimeType);
        res.setHeader(
          "Cache-Control",
          isImageView ? "private, max-age=86400" : "private, max-age=300"
        );

        const encodedFileName = encodeURIComponent(fileName);
        if (!isForceDownload && (mimeType.startsWith("image/") || mimeType === "application/pdf")) {
          res.setHeader(
            "Content-Disposition",
            `inline; filename*=UTF-8''${encodedFileName}`
          );
        } else {
          res.setHeader(
            "Content-Disposition",
            `attachment; filename*=UTF-8''${encodedFileName}`
          );
        }

        const stream = response.data;
        const cleanup = () => {
          if (stream && !stream.destroyed && typeof stream.destroy === "function") {
            stream.destroy();
          }
        };

        req.on("close", cleanup);
        res.on("close", cleanup);

        stream
          .on("end", () => {
            req.off?.("close", cleanup);
            res.off?.("close", cleanup);
          })
          .on("error", (err: any) => {
            req.off?.("close", cleanup);
            res.off?.("close", cleanup);
            cleanup();

            const isAbort =
              err?.message === "aborted" ||
              err?.message?.includes?.("aborted") ||
              err?.code === "ERR_STREAM_PREMATURE_CLOSE" ||
              err?.code === "ECONNRESET" ||
              err?.name === "AbortError" ||
              req.destroyed ||
              res.destroyed ||
              res.writableEnded;

            if (!isAbort) {
              console.error("Error streaming drive file:", err);
            }

            if (!res.headersSent && !res.destroyed && !res.writableEnded) {
              res.statusCode = 500;
              res.end("Error streaming file");
            }
          })
          .pipe(res);
        return;
      } catch (error: any) {
        const status = error.response?.status || error.status || 500;
        if (status === 404) {
          res.statusCode = 404;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(JSON.stringify({ error: "File not found", fileId }));
        } else {
          console.error(`Error fetching drive file (${status}):`, error.message || error);
          res.statusCode = status;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(JSON.stringify({ error: error.message || "Error fetching file" }));
        }
        return;
      }
    }

    // MOVE_FILE (moves files or folders by ID without copying, preserving file IDs)
    else if (resolvedAction === "MOVE_FILE") {
      if (
        staffPermCtx &&
        !requireAnyPermission(
          res,
          staffPermCtx,
          [
            { menu: "task-list", action: "edit" },
            { menu: "customer-list", action: "edit" },
            { menu: "task-guide", action: "edit" },
            { menu: "immigration-tasks", action: "edit" },
          ],
          "파일 이동 권한이 없습니다."
        )
      ) {
        return;
      }
      const fileId = body.fileId || urlObj.searchParams.get("fileId");
      const addParents = body.addParents || urlObj.searchParams.get("addParents");
      const removeParents = body.removeParents || urlObj.searchParams.get("removeParents");
      const removeCurrentParents =
        body.removeCurrentParents === true ||
        body.removeCurrentParents === "true" ||
        urlObj.searchParams.get("removeCurrentParents") === "true";

      if (!fileId || !addParents) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: "Missing fileId or addParents" }));
        return;
      }

      const metaRes = await drive.files.get({
        fileId,
        fields: "id, name, mimeType, parents",
        supportsAllDrives: true,
      });
      const prevParents: string[] = Array.isArray(metaRes.data?.parents)
        ? metaRes.data.parents
        : [];

      const computedRemoveParents = removeParents
        ? String(removeParents)
        : removeCurrentParents
          ? prevParents.filter((p) => p !== addParents).join(",")
          : "";

      // Idempotent guard: already located exclusively in target parent
      if (prevParents.includes(addParents) && !computedRemoveParents) {
        res.statusCode = 200;
        res.end(
          JSON.stringify({
            success: true,
            alreadyInTarget: true,
            file: metaRes.data,
            prevParents,
          })
        );
        return;
      }

      const updateParams: any = {
        fileId,
        addParents,
        supportsAllDrives: true,
        fields: "id, name, mimeType, parents",
      };
      if (computedRemoveParents) {
        updateParams.removeParents = computedRemoveParents;
      }

      const response = await drive.files.update(updateParams);
      res.statusCode = 200;
      res.end(JSON.stringify({ success: true, file: response.data, prevParents }));
      return;
    }

    // DELETE_FILE
    else if (resolvedAction === "DELETE_FILE") {
      if (
        staffPermCtx &&
        !requireAnyPermission(
          res,
          staffPermCtx,
          [
            { menu: "task-list", action: "delete" },
            { menu: "customer-list", action: "delete" },
            { menu: "task-guide", action: "delete" },
            { menu: "immigration-tasks", action: "delete" },
          ],
          "파일 삭제 권한이 없습니다."
        )
      ) {
        return;
      }
      const fileId =
        body.fileId ||
        urlObj.searchParams.get("fileId") ||
        (req.url?.match(/\/api\/drive-file\/([^?]+)/)?.[1] ?? "");

      if (!fileId) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: "Missing fileId" }));
        return;
      }

      try {
        await drive.files.delete({ fileId });
        res.statusCode = 200;
        res.end(JSON.stringify({ success: true }));
      } catch (delErr: any) {
        if (delErr.response?.status === 404 || delErr.status === 404) {
          res.statusCode = 200;
          res.end(JSON.stringify({ success: true, message: "File already deleted" }));
          return;
        }
        throw delErr;
      }
      return;
    }

    // DELETE_FOLDER
    else if (resolvedAction === "DELETE_FOLDER") {
      if (
        staffPermCtx &&
        !requireAnyPermission(
          res,
          staffPermCtx,
          [
            { menu: "task-list", action: "delete" },
            { menu: "customer-list", action: "delete" },
            { menu: "task-guide", action: "delete" },
            { menu: "immigration-tasks", action: "delete" },
          ],
          "폴더 삭제 권한이 없습니다."
        )
      ) {
        return;
      }
      const folderId =
        body.folderId ||
        urlObj.searchParams.get("folderId") ||
        (req.url?.match(/\/api\/drive-folder\/([^?]+)/)?.[1] ?? "");

      if (!folderId) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: "Missing folderId" }));
        return;
      }

      const filesRes = await drive.files.list({
        q: `'${folderId}' in parents and trashed = false`,
        fields: "files(id)",
      });

      if (filesRes.data.files && filesRes.data.files.length === 0) {
        try {
          await drive.files.delete({ fileId: folderId });
          res.statusCode = 200;
          res.end(JSON.stringify({ success: true, deleted: true }));
          return;
        } catch (delErr: any) {
          if (delErr.response?.status === 404 || delErr.status === 404) {
            res.statusCode = 200;
            res.end(
              JSON.stringify({
                success: true,
                deleted: true,
                message: "Folder already deleted",
              })
            );
            return;
          }
          throw delErr;
        }
      } else {
        res.statusCode = 200;
        res.end(JSON.stringify({ success: true, deleted: false, reason: "not_empty" }));
        return;
      }
    }

    // 2. LIST_FOLDER
    else if (resolvedAction === "LIST_FOLDER") {
      const folderId =
        body.folderId ||
        urlObj.searchParams.get("folderId") ||
        (req.url?.match(/\/api\/drive-(?:action|list-folder)\/([^?]+)/)?.[1] ?? "");

      if (!folderId) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: "Missing folderId" }));
        return;
      }

      const response = await drive.files.list({
        q: `'${folderId}' in parents and trashed = false`,
        fields: "files(id, name, mimeType, size, webViewLink, modifiedTime, parents)",
        pageSize: 1000,
        includeItemsFromAllDrives: true,
        supportsAllDrives: true,
        corpora: "allDrives",
      });

      res.statusCode = 200;
      res.end(JSON.stringify({ files: response.data.files || [] }));
      return;
    }

    // 3. TRASH
    else if (resolvedAction === "TRASH") {
      if (
        staffPermCtx &&
        !requireAnyPermission(
          res,
          staffPermCtx,
          [
            { menu: "task-list", action: "delete" },
            { menu: "customer-list", action: "delete" },
            { menu: "task-guide", action: "delete" },
            { menu: "immigration-tasks", action: "delete" },
          ],
          "파일 삭제 권한이 없습니다."
        )
      ) {
        return;
      }
      const fileId =
        body.fileId ||
        urlObj.searchParams.get("fileId") ||
        (req.url?.match(/\/api\/drive-(?:action|trash)\/([^?]+)/)?.[1] ?? "");

      if (!fileId) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: "Missing fileId" }));
        return;
      }

      try {
        await drive.files.update({
          fileId,
          requestBody: { trashed: true },
        });

        res.statusCode = 200;
        res.end(JSON.stringify({ success: true }));
      } catch (trashErr: any) {
        if (trashErr?.response?.status === 404 || trashErr?.status === 404) {
          res.statusCode = 200;
          res.end(JSON.stringify({ success: true, message: "File already not found or trashed" }));
          return;
        }
        throw trashErr;
      }
      return;
    }

    // 4. UPLOAD_SESSION
    else if (resolvedAction === "UPLOAD_SESSION") {
      if (
        staffPermCtx &&
        !requireAnyPermission(
          res,
          staffPermCtx,
          [
            { menu: "task-list", action: "create" },
            { menu: "task-list", action: "edit" },
            { menu: "customer-list", action: "create" },
            { menu: "customer-list", action: "edit" },
            { menu: "task-guide", action: "create" },
            { menu: "task-guide", action: "edit" },
            { menu: "immigration-tasks", action: "create" },
            { menu: "immigration-tasks", action: "edit" },
          ],
          "파일 업로드 권한이 없습니다."
        )
      ) {
        return;
      }
      if (isMultipartPost) {
        res.statusCode = 400;
        res.end(
          JSON.stringify({
            error:
              "Direct multipart upload is not supported on serverless deployment. Use UPLOAD_SESSION with JSON metadata.",
          })
        );
        return;
      }

      const { folderId, filename, contentType, fileSize, origin } = body;

      if (
        !folderId ||
        typeof folderId !== "string" ||
        !folderId.trim() ||
        folderId.includes("/") ||
        !filename ||
        typeof filename !== "string" ||
        !filename.trim()
      ) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: "Missing or invalid folderId or filename" }));
        return;
      }

      const cleanFolderId = folderId.trim();
      const cleanFilename = filename.trim().replace(/[/\\]/g, "_");

      const tokenRes = await client.getAccessToken();
      if (!tokenRes || !tokenRes.token) {
        throw new Error("Failed to acquire access token from refresh token");
      }

      const axios = (await import("axios")).default;
      const sessionRes = await axios.post(
        `https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable`,
        {
          name: cleanFilename,
          parents: [cleanFolderId],
        },
        {
          headers: {
            Authorization: `Bearer ${tokenRes.token}`,
            "X-Upload-Content-Type": contentType || "application/octet-stream",
            "X-Upload-Content-Length": (fileSize || 0).toString(),
            "Content-Type": "application/json; charset=UTF-8",
            Origin: origin || "",
          },
        }
      );

      const uploadUrl = sessionRes.headers.location;
      if (!uploadUrl) {
        throw new Error("Google did not return an upload URL");
      }

      res.statusCode = 200;
      res.end(JSON.stringify({ uploadUrl }));
      return;
    }

    // 4.5. SHARE_FILE / ENSURE_PERMISSIONS
    else if (resolvedAction === "SHARE_FILE" || resolvedAction === "ENSURE_PERMISSIONS") {
      if (
        staffPermCtx &&
        !requireAnyPermission(
          res,
          staffPermCtx,
          [
            { menu: "task-list", action: "edit" },
            { menu: "customer-list", action: "edit" },
            { menu: "task-guide", action: "edit" },
            { menu: "immigration-tasks", action: "edit" },
          ],
          "파일 권한 설정 권한이 없습니다."
        )
      ) {
        return;
      }
      const fileId = body.fileId || urlObj.searchParams.get("fileId");
      if (!fileId) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: "Missing fileId" }));
        return;
      }
      try {
        await drive.permissions.create({
          fileId,
          requestBody: {
            role: "reader",
            type: "anyone",
          },
        });
        res.statusCode = 200;
        res.end(JSON.stringify({ success: true }));
      } catch (err: any) {
        console.warn(`[drive-action] Failed to set public reader permission for ${fileId}:`, err?.message);
        res.statusCode = 200;
        res.end(JSON.stringify({ success: false, error: err?.message }));
      }
      return;
    }

    // 5. GET_TEMPLATES
    else if (resolvedAction === "GET_TEMPLATES") {
      if (!client) {
        res.statusCode = 200;
        res.end(JSON.stringify([]));
        return;
      }

      const drive = google.drive({ version: "v3", auth: client });

      // 1. Get root template folder
      const rootRes = await drive.files.list({
        q: "name = 'NAMU_Uploads' and mimeType = 'application/vnd.google-apps.folder' and trashed = false",
        fields: "files(id)",
        includeItemsFromAllDrives: true,
        supportsAllDrives: true,
        corpora: "allDrives",
      });
      const rootId = rootRes.data.files?.[0]?.id;
      if (!rootId) {
        res.statusCode = 200;
        res.end(JSON.stringify([]));
        return;
      }

      const templatesRootRes = await drive.files.list({
        q: `name = '서식관리' and '${rootId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
        fields: "files(id)",
        includeItemsFromAllDrives: true,
        supportsAllDrives: true,
        corpora: "allDrives",
      });
      const templatesRootId = templatesRootRes.data.files?.[0]?.id;
      if (!templatesRootId) {
        res.statusCode = 200;
        res.end(JSON.stringify([]));
        return;
      }

      // 2. List categories (folders)
      const categoriesRes = await drive.files.list({
        q: `'${templatesRootId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
        fields: "files(id, name)",
        includeItemsFromAllDrives: true,
        supportsAllDrives: true,
        corpora: "allDrives",
      });

      const categories = categoriesRes.data.files || [];
      const allTemplates: any[] = [];

      // 3. List files in each category
      for (const cat of categories) {
        if (!cat.id) continue;
        const directFilesRes = await drive.files.list({
          q: `'${cat.id}' in parents and mimeType != 'application/vnd.google-apps.folder' and trashed = false`,
          fields: "files(id, name, mimeType, webViewLink, size, createdTime)",
          includeItemsFromAllDrives: true,
          supportsAllDrives: true,
          corpora: "allDrives",
        });
        const directFiles = directFilesRes.data.files || [];

        const subfoldersRes = await drive.files.list({
          q: `'${cat.id}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
          fields: "files(id, name)",
          includeItemsFromAllDrives: true,
          supportsAllDrives: true,
          corpora: "allDrives",
        });
        const subfolders = subfoldersRes.data.files || [];

        let allCategoryFiles = [...directFiles];

        for (const folder of subfolders) {
          if (!folder.id) continue;
          const subFilesRes = await drive.files.list({
            q: `'${folder.id}' in parents and mimeType != 'application/vnd.google-apps.folder' and trashed = false`,
            fields: "files(id, name, mimeType, webViewLink, size, createdTime)",
            includeItemsFromAllDrives: true,
            supportsAllDrives: true,
            corpora: "allDrives",
          });
          if (subFilesRes.data.files) {
            allCategoryFiles = [...allCategoryFiles, ...subFilesRes.data.files];
          }
        }

        allCategoryFiles.forEach((f) => {
          allTemplates.push({
            id: f.id,
            name: f.name,
            fileName: f.name,
            category: cat.name,
            webViewLink: f.webViewLink,
            fileData: f.webViewLink,
            size: f.size,
            createdAt: f.createdTime,
            driveFileId: f.id,
            driveFolderId: cat.id,
          });
        });
      }

      res.statusCode = 200;
      res.end(JSON.stringify(allTemplates));
      return;
    }

    // 6. SUBMIT_SIGNATURE
    else if (resolvedAction === "SUBMIT_SIGNATURE") {
      const { token: rawToken, pngBase64, consent } = body;
      const token = typeof rawToken === "string" ? rawToken.trim() : "";
      if (!token || token.length > 256 || typeof pngBase64 !== "string" || !pngBase64.trim()) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: "Missing or invalid token or signature image" }));
        return;
      }
      if (!consent) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: "Consent is required" }));
        return;
      }

      const base64Data = pngBase64.replace(/^data:image\/png;base64,/, "");
      const buffer = Buffer.from(base64Data, "base64");
      const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      if (
        buffer.length < 8 ||
        buffer.length > 2 * 1024 * 1024 ||
        !buffer.subarray(0, 8).equals(PNG_MAGIC)
      ) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: "Invalid PNG signature image" }));
        return;
      }

      let db: any = null;
      try {
        db = await getLocalAdminDb();
      } catch (err: any) {
        console.error("[drive-action] Firebase Admin DB init error:", err?.message || err);
        res.statusCode = 500;
        res.end(JSON.stringify({ error: err?.message || "FIREBASE_SERVICE_ACCOUNT_KEY is not configured" }));
        return;
      }
      if (!db) {
        res.statusCode = 500;
        res.end(JSON.stringify({ error: "FIREBASE_SERVICE_ACCOUNT_KEY is not configured" }));
        return;
      }

      const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
      let tokenRef = db.collection("signature_tokens").doc(tokenHash);
      let tokenSnap = await tokenRef.get();
      if (!tokenSnap.exists) {
        // Fallback for legacy unhashed tokens
        tokenRef = db.collection("signature_tokens").doc(token);
        tokenSnap = await tokenRef.get();
      }
      if (!tokenSnap.exists) {
        res.statusCode = 404;
        res.end(JSON.stringify({ error: "Token not found" }));
        return;
      }

      const tokenData = tokenSnap.data();
      if (tokenData.status !== "PENDING") {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: "Token is no longer valid", status: tokenData.status || "INVALID" }));
        return;
      }

      if (typeof tokenData.expiresAt !== "number" || Date.now() > tokenData.expiresAt) {
        await tokenRef.update({ status: "EXPIRED" });
        res.statusCode = 400;
        res.end(JSON.stringify({ error: "Token has expired", status: "EXPIRED" }));
        return;
      }

      const { customerId, customerName } = tokenData;
      if (!customerId || typeof customerId !== "string") {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: "Token is missing target customer" }));
        return;
      }

      const customerRef = db.collection("customers").doc(customerId);
      const customerSnap = await customerRef.get();
      if (!customerSnap.exists) {
        res.statusCode = 404;
        res.end(JSON.stringify({ error: "Customer not found" }));
        return;
      }
      const customerData = customerSnap.data() || {};
      const currentVersion = Number(customerData.signatureVersionCount || customerData.activeSignature?.version || 0);
      const nextVersion = currentVersion + 1;

      // Step 1: Upload to Google Drive
      // Location: NAMU_Uploads / 고객문서 / {고객명} / 공통서류 / 전자서명
      const signatureFolderId = await ensureCustomerSignatureFolder(
        drive,
        customerName || customerData.name || "고객",
        customerData.driveFolderId
      );

      const yyyymmdd = new Date().toISOString().slice(0, 10).replace(/-/g, "");
      const fileName = `전자서명_v${nextVersion}_${yyyymmdd}.png`;

      const fileRes = await drive.files.create({
        requestBody: {
          name: fileName,
          parents: [signatureFolderId],
          mimeType: "image/png",
        },
        media: {
          mimeType: "image/png",
          body: Readable.from(buffer),
        },
        fields: "id, name, webViewLink, size",
        supportsAllDrives: true,
      });

      const driveFileId = fileRes.data.id;
      if (!driveFileId) {
        throw new Error("Failed to upload signature file to Google Drive");
      }

      // Ensure reader permission
      try {
        await drive.permissions.create({
          fileId: driveFileId,
          requestBody: { role: "reader", type: "anyone" },
        });
      } catch {}

      // Step 2: Metadata save in task_files
      const nowIso = new Date().toISOString();
      const fileMeta = {
        name: fileName,
        originalName: fileName,
        mimeType: "image/png",
        size: buffer.length,
        category: "전자서명",
        fileScope: "CUSTOMER",
        scopeKey: `customer_${customerId}`,
        customerId,
        driveFileId,
        driveFolderId: signatureFolderId,
        webViewLink: fileRes.data.webViewLink || "",
        uploadedAt: nowIso,
        version: nextVersion,
        createdAt: nowIso,
      };
      await db.collection("task_files").add(fileMeta);

      // Step 3: Update customer.activeSignature (Source of Truth)
      const activeSignature = {
        fileId: driveFileId,
        fileName,
        webViewLink: fileRes.data.webViewLink || "",
        version: nextVersion,
        capturedAt: nowIso,
        updatedAt: nowIso,
        consentAt: nowIso,
        consentVersion: "v1.0",
      };

      await customerRef.update({
        activeSignature,
        signatureVersionCount: nextVersion,
        updatedAt: nowIso,
      });

      // Step 4: Token COMPLETED
      await tokenRef.update({
        status: "COMPLETED",
        usedAt: Date.now(),
        fileId: driveFileId,
        fileName,
        version: nextVersion,
      });

      res.statusCode = 200;
      res.end(
        JSON.stringify({
          success: true,
          version: nextVersion,
          fileId: driveFileId,
          fileName,
          activeSignature,
        })
      );
      return;
    }

    // 7. DELETE_ROOT_FOLDER (Admin only - mirrors DELETE /api/drive-root-folder)
    else if (resolvedAction === "DELETE_ROOT_FOLDER") {
      if (req.method !== "DELETE") {
        res.statusCode = 405;
        res.end(JSON.stringify({ error: "Method not allowed. Use DELETE." }));
        return;
      }
      if (!staffAuth || !requireStaffRole(res, staffAuth, ["admin"])) {
        return;
      }
      const rootRes = await drive.files.list({
        q: "name = 'NAMU_Uploads' and mimeType = 'application/vnd.google-apps.folder' and trashed = false",
        fields: "files(id)",
        includeItemsFromAllDrives: true,
        supportsAllDrives: true,
        corpora: "allDrives",
      });
      const rootId = rootRes.data.files?.[0]?.id;
      if (rootId) {
        try {
          await drive.files.delete({ fileId: rootId, supportsAllDrives: true });
        } catch (deleteError: any) {
          if (deleteError.response?.status !== 404 && deleteError.status !== 404) {
            throw deleteError;
          }
        }
      }
      res.statusCode = 200;
      res.end(JSON.stringify({ success: true, deleted: !!rootId }));
      return;
    }

    // 8. RENAME_FILE (mirrors POST /api/rename-drive-file)
    else if (resolvedAction === "RENAME_FILE") {
      if (req.method !== "POST") {
        res.statusCode = 405;
        res.end(JSON.stringify({ error: "Method not allowed. Use POST." }));
        return;
      }
      if (
        staffPermCtx &&
        !requireAnyPermission(
          res,
          staffPermCtx,
          [
            { menu: "task-list", action: "edit" },
            { menu: "customer-list", action: "edit" },
            { menu: "task-guide", action: "edit" },
            { menu: "immigration-tasks", action: "edit" },
          ],
          "파일 이름 변경 권한이 없습니다."
        )
      ) {
        return;
      }
      const fileId = typeof body.fileId === "string" ? body.fileId.trim() : "";
      const newName = typeof body.newName === "string" ? body.newName.trim() : "";
      if (!fileId || !newName || fileId.includes("/")) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: "fileId and newName are required" }));
        return;
      }
      const driveRes = await drive.files.update({
        fileId,
        requestBody: { name: newName },
        fields: "id, name",
        supportsAllDrives: true,
      });
      res.statusCode = 200;
      res.end(JSON.stringify({ success: true, file: driveRes.data }));
      return;
    }

    // 9. RENAME_FOLDER (mirrors POST /api/rename-drive-folder)
    else if (resolvedAction === "RENAME_FOLDER") {
      if (req.method !== "POST") {
        res.statusCode = 405;
        res.end(JSON.stringify({ error: "Method not allowed. Use POST." }));
        return;
      }
      if (
        staffPermCtx &&
        !requireAnyPermission(
          res,
          staffPermCtx,
          [
            { menu: "task-list", action: "edit" },
            { menu: "customer-list", action: "edit" },
            { menu: "task-guide", action: "edit" },
            { menu: "immigration-tasks", action: "edit" },
          ],
          "폴더 이름 변경 권한이 없습니다."
        )
      ) {
        return;
      }
      const folderId =
        typeof body.folderId === "string"
          ? body.folderId.trim()
          : typeof body.fileId === "string"
            ? body.fileId.trim()
            : "";
      const newName = typeof body.newName === "string" ? body.newName.trim() : "";
      const protectedIds = new Set(["namu_uploads", "root", "mydrive", "appdata"]);
      if (
        !folderId ||
        !newName ||
        folderId.includes("/") ||
        protectedIds.has(folderId.toLowerCase())
      ) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: "Valid folderId and newName are required" }));
        return;
      }
      const driveRes = await drive.files.update({
        fileId: folderId,
        requestBody: { name: newName },
        fields: "id, name",
        supportsAllDrives: true,
      });
      res.statusCode = 200;
      res.end(JSON.stringify({ success: true, folder: driveRes.data, file: driveRes.data }));
      return;
    }

    // 10. CLEANUP_MARKDOWN_IMAGES (mirrors POST /api/cleanup-markdown-images)
    else if (resolvedAction === "CLEANUP_MARKDOWN_IMAGES") {
      if (req.method !== "POST") {
        res.statusCode = 405;
        res.end(JSON.stringify({ error: "Method not allowed. Use POST." }));
        return;
      }
      if (
        staffPermCtx &&
        !requireAnyPermission(
          res,
          staffPermCtx,
          [
            { menu: "task-guide", action: "edit" },
            { menu: "task-guide", action: "delete" },
            { menu: "sns", action: "edit" },
            { menu: "sns", action: "delete" },
            { menu: "adminSettings", action: "edit" },
            { menu: "adminSettings", action: "delete" },
          ],
          "이미지 정리 권한이 없습니다."
        )
      ) {
        return;
      }
      const { deletedFileIds, title, paths } = body;

      if (Array.isArray(deletedFileIds)) {
        for (const rawFileId of deletedFileIds) {
          const fileId = typeof rawFileId === "string" ? rawFileId.trim() : "";
          if (!fileId || fileId.includes("/")) continue;
          try {
            await drive.files.delete({ fileId, supportsAllDrives: true });
          } catch (e: any) {
            if (e?.response?.status !== 404 && e?.status !== 404) {
              console.warn(`[drive-action] Failed to delete markdown image ${fileId}:`, e?.message);
            }
          }
        }
      }

      if (Array.isArray(paths) && paths.length > 0) {
        const cleanPaths = paths
          .filter((p: any): p is string => typeof p === "string" && p.trim().length > 0)
          .map((p: string) => p.trim());
        if (cleanPaths.length > 0) {
          let parentFolder = await getOrCreateFolder(drive, null, "NAMU_Uploads");
          for (let i = 0; i < cleanPaths.length - 1; i++) {
            parentFolder = await getOrCreateFolder(drive, parentFolder, cleanPaths[i]);
          }
          const leafTarget = cleanPaths[cleanPaths.length - 1];
          const titleRes = await drive.files.list({
            q: `name = '${leafTarget.replace(/'/g, "\\'")}' and '${parentFolder}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
            fields: "files(id)",
            includeItemsFromAllDrives: true,
            supportsAllDrives: true,
            corpora: "allDrives",
          });

          if (titleRes.data.files && titleRes.data.files.length > 0) {
            const folderId = titleRes.data.files[0].id;
            if (folderId) {
              const contentsRes = await drive.files.list({
                q: `'${folderId}' in parents and trashed = false`,
                fields: "files(id)",
                pageSize: 1,
                includeItemsFromAllDrives: true,
                supportsAllDrives: true,
                corpora: "allDrives",
              });

              if (!contentsRes.data.files || contentsRes.data.files.length === 0) {
                await drive.files.delete({ fileId: folderId, supportsAllDrives: true });
              }
            }
          }
        }
      } else if (typeof title === "string" && title.trim()) {
        const cleanTitle = title.trim();
        const rootFolder = await getOrCreateFolder(drive, null, "NAMU_Uploads");
        const imagesFolder = await getOrCreateFolder(drive, rootFolder, "MarkdownImages");

        const titleRes = await drive.files.list({
          q: `name = '${cleanTitle.replace(/'/g, "\\'")}' and '${imagesFolder}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
          fields: "files(id)",
          includeItemsFromAllDrives: true,
          supportsAllDrives: true,
          corpora: "allDrives",
        });

        if (titleRes.data.files && titleRes.data.files.length > 0) {
          const folderId = titleRes.data.files[0].id;
          if (folderId) {
            const contentsRes = await drive.files.list({
              q: `'${folderId}' in parents and trashed = false`,
              fields: "files(id)",
              pageSize: 1,
              includeItemsFromAllDrives: true,
              supportsAllDrives: true,
              corpora: "allDrives",
            });

            if (!contentsRes.data.files || contentsRes.data.files.length === 0) {
              await drive.files.delete({ fileId: folderId, supportsAllDrives: true });
            }
          }
        }
      }

      res.statusCode = 200;
      res.end(JSON.stringify({ success: true }));
      return;
    }

    res.statusCode = 400;
    res.end(JSON.stringify({ error: `Unknown or missing action: ${resolvedAction || action}` }));
  } catch (error: any) {
    console.error("[drive-action] Error:", error?.response?.data || error?.message || error);
    const message = error?.response?.data?.error?.message || error?.message || "Drive action failed";
    res.statusCode = error?.response?.status || 500;
    res.end(JSON.stringify({ error: message }));
  }
}
