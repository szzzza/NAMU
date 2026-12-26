import type { IncomingMessage, ServerResponse } from "http";
import path from "path";
import fs from "fs";
import { verifyStaffRequest, requireStaffRole, sendStaffAuthError } from "../server/auth/verifyStaffRequest.js";
import { loadServerPermissionContext, requireAnyPermission } from "../server/auth/permissionEvaluator.js";

export interface CustomerFolderInputData {
  name?: string;
  customerName?: string;
  nameKor?: string;
  koreanName?: string;
  nameKo?: string;
  nameEng?: string;
  englishName?: string;
  nameEn?: string;
  passportName?: string;
  contact?: string;
  phone?: string;
  phoneNumber?: string;
  tel?: string;
  mobile?: string;
  [key: string]: any;
}

export function normalizeContactNumber(contact?: string): string {
  if (!contact) return "";
  let cleaned = contact.trim();
  cleaned = cleaned.replace(/^\+?82[- ]?/, "0");
  cleaned = cleaned.replace(/\D/g, "");
  if (cleaned.startsWith("10") && cleaned.length === 10) {
    cleaned = "0" + cleaned;
  }
  return cleaned;
}

export function parseCustomerNameAndContact(data: CustomerFolderInputData) {
  let eng = (
    data.nameEng ||
    data.englishName ||
    data.nameEn ||
    data.passportName ||
    ""
  ).trim();

  let kor = (
    data.nameKor ||
    data.koreanName ||
    data.nameKo ||
    ""
  ).trim();

  const rawContact = (
    data.contact ||
    data.phone ||
    data.phoneNumber ||
    data.tel ||
    data.mobile ||
    ""
  ).trim();

  const normalizedContact = normalizeContactNumber(rawContact);
  const fallbackName = (data.name || data.customerName || "").trim();

  if (fallbackName) {
    const parenMatch = fallbackName.match(
      /^(.*?)\s*[\(\[\{（〔]([^\)\]\}）〕]+)[\)\]\}）〕]\s*(.*)$/
    );
    if (parenMatch) {
      const part1 = (parenMatch[1] + " " + parenMatch[3]).trim();
      const part2 = parenMatch[2].trim();

      const isPart1Kor = /[가-힣]/.test(part1);
      const isPart2Kor = /[가-힣]/.test(part2);
      const isPart1Eng = /[a-zA-Z]/.test(part1);
      const isPart2Eng = /[a-zA-Z]/.test(part2);

      if (isPart1Eng && isPart2Kor) {
        if (!eng) eng = part1;
        if (!kor) kor = part2;
      } else if (isPart2Eng && isPart1Kor) {
        if (!eng) eng = part2;
        if (!kor) kor = part1;
      } else {
        if (!eng && isPart1Eng) eng = part1;
        if (!kor && isPart2Kor) kor = part2;
        if (!eng && isPart2Eng) eng = part2;
        if (!kor && isPart1Kor) kor = part1;
      }
    } else if (fallbackName.includes("_")) {
      const parts = fallbackName.split("_").map((p) => p.trim());
      parts.forEach((p) => {
        if (/[a-zA-Z]/.test(p) && !eng) eng = p;
        else if (/[가-힣]/.test(p) && !kor) kor = p;
      });
    } else {
      const isKor = /[가-힣]/.test(fallbackName);
      const isEng = /[a-zA-Z]/.test(fallbackName);
      if (isKor && !kor) {
        kor = fallbackName;
      } else if (isEng && !eng) {
        eng = fallbackName;
      }
    }
  }

  if (eng && /[가-힣]/.test(eng) && !kor) {
    kor = eng;
    eng = "";
  }
  if (kor && /[a-zA-Z]/.test(kor) && !eng) {
    eng = kor;
    kor = "";
  }

  return {
    eng: eng.trim(),
    kor: kor.trim(),
    contact: normalizedContact,
  };
}

export function buildCustomerFolderName(data: CustomerFolderInputData): string {
  const { eng, kor, contact } = parseCustomerNameAndContact(data);

  if (eng && kor) {
    return `${eng}_${kor}`;
  }
  if (kor) {
    return kor;
  }
  if (eng) {
    return eng;
  }
  if (contact) {
    return contact;
  }

  return "고객";
}

export function buildJobSeekerFolderName(
  managementNo: string,
  data: CustomerFolderInputData
): string {
  const { eng, kor, contact } = parseCustomerNameAndContact(data);
  const cleanMgmtNo = (managementNo || "").trim();
  const repName = (eng && kor) ? `${eng}_${kor}` : (eng || kor || contact || "구직자");

  if (cleanMgmtNo) {
    return `${cleanMgmtNo}_${repName}`;
  }
  return repName;
}

let cachedAdminApp: any = null;
let cachedAdminDb: any = null;
let lastAdminDbInitError: string | null = null;

function sanitizeErrorReason(err: unknown, fallback: string): string {
  const raw =
    typeof err === "string"
      ? err
      : (err as any)?.message || (err as any)?.code || "";
  if (!raw || typeof raw !== "string") return fallback;
  const cleaned = raw
    .replace(/-----BEGIN [^-]+-----[\s\S]*?-----END [^-]+-----/g, "[REDACTED]")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return fallback;
  return cleaned.length > 200 ? `${cleaned.slice(0, 200)}...` : cleaned;
}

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

async function getLocalAdminApp(): Promise<any> {
  if (cachedAdminApp) return cachedAdminApp;
  lastAdminDbInitError = null;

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
      console.warn("[ensure-folder] Failed to parse FIREBASE_SERVICE_ACCOUNT_KEY:", err?.message || err);
      lastAdminDbInitError = "FIREBASE_SERVICE_ACCOUNT_KEY 환경변수 형식을 해석할 수 없습니다.";
      return null;
    }
  } else if (saPath && fs.existsSync(saPath)) {
    try {
      serviceAccount = parseServiceAccount(fs.readFileSync(saPath, "utf8"));
    } catch (err: any) {
      console.warn("[ensure-folder] Failed to read GOOGLE_APPLICATION_CREDENTIALS:", err?.message || err);
      lastAdminDbInitError = "GOOGLE_APPLICATION_CREDENTIALS 서비스 계정 파일을 읽을 수 없습니다.";
      return null;
    }
  } else if (fs.existsSync(localSaPath)) {
    try {
      serviceAccount = parseServiceAccount(fs.readFileSync(localSaPath, "utf8"));
    } catch (err: any) {
      console.warn("[ensure-folder] Failed to read service-account.json:", err?.message || err);
      lastAdminDbInitError = "service-account.json 파일을 읽을 수 없습니다.";
      return null;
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
      console.warn("[ensure-folder] Firebase Admin cert init warning:", initErr?.message || initErr);
      lastAdminDbInitError = `Firebase Admin 인증서 초기화 실패: ${sanitizeErrorReason(initErr, "인증 정보 오류")}`;
      return null;
    }
  }

  if (isVercelOrExternalProduction()) {
    console.warn("[ensure-folder] FIREBASE_SERVICE_ACCOUNT_KEY is not configured on Vercel. Skipping Admin init.");
    lastAdminDbInitError = "서버 환경에 FIREBASE_SERVICE_ACCOUNT_KEY가 설정되어 있지 않습니다.";
    return null;
  }

  try {
    if (backendProjectId) {
      cachedAdminApp = adminApp.initializeApp({
        projectId: backendProjectId,
        storageBucket: config?.storageBucket,
      });
    } else {
      cachedAdminApp = adminApp.initializeApp();
    }
    return cachedAdminApp;
  } catch (adcErr: any) {
    console.warn("[ensure-folder] Firebase Admin ADC init warning:", adcErr?.message || adcErr);
    lastAdminDbInitError = `Firebase Admin 기본 인증 초기화 실패: ${sanitizeErrorReason(adcErr, "초기화 오류")}`;
    return null;
  }
}

async function getLocalAdminDb(): Promise<any> {
  if (cachedAdminDb) return cachedAdminDb;
  lastAdminDbInitError = null;

  try {
    const app = await getLocalAdminApp();
    if (!app) {
      if (!lastAdminDbInitError) {
        lastAdminDbInitError = "Firebase Admin 앱을 초기화할 수 없습니다.";
      }
      return null;
    }

    const adminFirestore = await import("firebase-admin/firestore");

    let config: any = {};
    const configPath = path.join(process.cwd(), "firebase-applet-config.json");
    if (fs.existsSync(configPath)) {
      try {
        config = JSON.parse(fs.readFileSync(configPath, "utf8"));
      } catch {}
    }

    const backendDbId = process.env.FIREBASE_DATABASE_ID || config?.firestoreDatabaseId;
    if (backendDbId) {
      cachedAdminDb = adminFirestore.getFirestore(app, backendDbId);
    } else {
      cachedAdminDb = adminFirestore.getFirestore(app);
    }
    return cachedAdminDb;
  } catch (err) {
    console.warn("[ensure-folder] Firebase Admin DB init warning:", err);
    lastAdminDbInitError = `Firestore 연결 초기화 실패: ${sanitizeErrorReason(err, "초기화 오류")}`;
    return null;
  }
}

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
    throw new Error(
      "Admin Google Drive credentials are not fully configured in environment variables."
    );
  }
  const client = new googleObj.auth.OAuth2(
    adminClientId,
    adminClientSecret,
    cleanEnv(process.env.APP_URL) || "https://developers.google.com/oauthplayground"
  );
  client.setCredentials({ refresh_token: adminRefreshToken });
  return client;
}

/**
 * Checks if a Google Drive folder ID exists and is not trashed.
 * Returns { status: 'exists', name } if valid, or { status: 'missing' } ONLY when
 * the folder is genuinely 404 / notFound or trashed.
 * Any transient / auth / quota / network / 5xx error is re-thrown so callers do NOT
 * reset driveFolderId or create duplicate folders.
 */
async function checkDriveFolderStatus(
  drive: any,
  folderId?: string | null
): Promise<{ status: "exists"; name?: string } | { status: "missing" }> {
  if (!folderId || typeof folderId !== "string" || folderId === "default" || folderId.trim() === "") {
    return { status: "missing" };
  }
  try {
    const res = await drive.files.get({
      fileId: folderId.trim(),
      fields: "id, name, trashed",
      supportsAllDrives: true,
    });
    if (res.data && !res.data.trashed) {
      return { status: "exists", name: res.data.name };
    }
    return { status: "missing" };
  } catch (err: any) {
    const status = Number(err?.code || err?.status || err?.response?.status || 0);
    const reason =
      err?.errors?.[0]?.reason ||
      err?.response?.data?.error?.errors?.[0]?.reason ||
      "";
    const message = String(err?.message || err?.response?.data?.error?.message || "");

    const isGenuinelyMissing =
      status === 404 ||
      reason === "notFound" ||
      /file not found/i.test(message);

    if (isGenuinelyMissing) {
      return { status: "missing" };
    }

    // Transient, auth, permission, quota, network, or 5xx error -> propagate error
    console.error(`[ensure-folder] Transient error checking folderId ${folderId}:`, message || err);
    throw err;
  }
}

/**
 * Checks whether any OTHER customer document in Firestore already uses the given Drive folder ID.
 * Returns true if owned by another customer (or if ownership cannot be verified safely).
 */
async function isDriveFolderOwnedByAnotherCustomer(
  db: any,
  driveFolderId: string,
  currentCustomerId: string
): Promise<boolean> {
  if (!db) {
    // Cannot verify ownership without Firestore Admin DB -> avoid risking cross-customer collision
    return true;
  }
  const snap = await db
    .collection("customers")
    .where("driveFolderId", "==", driveFolderId)
    .limit(5)
    .get();
  return snap.docs.some((d: any) => d.id !== currentCustomerId);
}

async function getFolderId(
  drive: any,
  parentId: string | null,
  name: string,
  userEmail?: string
): Promise<string> {
  const q = parentId
    ? `mimeType='application/vnd.google-apps.folder' and name='${name.replace(/'/g, "\\'")}' and '${parentId}' in parents and trashed=false`
    : `mimeType='application/vnd.google-apps.folder' and name='${name.replace(/'/g, "\\'")}' and trashed=false`;

  const res = await drive.files.list({
    q,
    fields: "files(id)",
    includeItemsFromAllDrives: true,
    supportsAllDrives: true,
    corpora: "allDrives",
  });

  let folderId: string;
  if (res.data.files && res.data.files.length > 0) {
    folderId = res.data.files[0].id;
  } else {
    const folder = await drive.files.create({
      requestBody: {
        name,
        mimeType: "application/vnd.google-apps.folder",
        parents: parentId ? [parentId] : [],
      },
      fields: "id",
    });
    folderId = folder.data.id!;
  }

  if (userEmail && folderId) {
    try {
      await drive.permissions.create({
        fileId: folderId,
        requestBody: {
          role: "writer",
          type: "user",
          emailAddress: userEmail,
        },
      });
    } catch (err) {
      // Non-critical permission sharing
    }
  }

  if (folderId) {
    try {
      await drive.permissions.create({
        fileId: folderId,
        requestBody: {
          role: "reader",
          type: "anyone",
        },
      });
    } catch (permErr) {
      // Non-critical
    }
  }

  return folderId;
}

async function parseBody(req: IncomingMessage): Promise<any> {
  if ((req as any).body && typeof (req as any).body === 'object') {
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

export const GUIDE_CATEGORY_LABELS: Record<string, string> = {
  visa: "출입국(VISA)",
  permit: "인허가",
  corp: "기업인증",
  land: "토지보상",
  etc: "기타",
  all: "기타",
};

export function normalizeGuideCategoryName(cat?: string): string {
  if (!cat) return "기타";
  const trimmed = cat.trim();
  if (GUIDE_CATEGORY_LABELS[trimmed]) {
    return GUIDE_CATEGORY_LABELS[trimmed];
  }
  const cleaned = trimmed.replace(/[/\\?%*:|"<>]/g, "_").replace(/\s+/g, " ").trim();
  return cleaned || "기타";
}

export function formatYYMMDD(val?: string | Date): string {
  const d = val ? new Date(val) : new Date();
  const validD = isNaN(d.getTime()) ? new Date() : d;
  const yy = String(validD.getFullYear()).slice(2);
  const mm = String(validD.getMonth() + 1).padStart(2, "0");
  const dd = String(validD.getDate()).padStart(2, "0");
  return `${yy}${mm}${dd}`;
}

export function buildGuidePostFolderName(title: string, postDate?: string | Date): string {
  const cleanTitle = (title || "게시글").trim().replace(/[/\\?%*:|"<>]/g, "_").replace(/\s+/g, " ");
  if (/^\d{6}_/.test(cleanTitle)) {
    return cleanTitle;
  }
  const yymmdd = formatYYMMDD(postDate);
  return `${yymmdd}_${cleanTitle}`;
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  if (req.method !== "POST") {
    res.statusCode = 405;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ error: "Method not allowed. Use POST." }));
    return;
  }

  const authResult = await verifyStaffRequest(req);
  if (!authResult.ok) {
    sendStaffAuthError(res, authResult);
    return;
  }
  const permCtx = await loadServerPermissionContext(req, authResult);

  try {
    const body = await parseBody(req);
    const { customerId, userEmail, managementNo, category, userName, taskFolder, postTitle, postDate, title } = body;

    const urlObj = new URL(req.url || "", "http://localhost");
    const rawPathname = String((req as any).originalUrl || req.url || "").split("?")[0];
    const queryType = String(urlObj.searchParams.get("type") || "").trim().toUpperCase();
    const isMarkdownImagesReq =
      body.type === "MARKDOWN_IMAGES" ||
      queryType === "MARKDOWN_IMAGES" ||
      rawPathname.includes("ensure-markdown-images-folder");

    if (isMarkdownImagesReq) {
      if (
        !requireAnyPermission(
          res,
          permCtx,
          [
            { menu: "task-guide", action: "create" },
            { menu: "task-guide", action: "edit" },
            { menu: "sns", action: "create" },
            { menu: "sns", action: "edit" },
            { menu: "immigration-tasks", action: "create" },
            { menu: "immigration-tasks", action: "edit" },
            { menu: "adminSettings", action: "create" },
            { menu: "adminSettings", action: "edit" },
          ],
          "이미지 폴더 생성 권한이 없습니다."
        )
      ) {
        return;
      }

      const { subFolder, paths } = body;
      const { google } = await import("googleapis");
      const client = getOAuth2Client(google);
      const drive = google.drive({ version: "v3", auth: client });

      let imagesFolder = await getFolderId(drive, null, "NAMU_Uploads", userEmail);
      if (Array.isArray(paths) && paths.length > 0) {
        for (const seg of paths) {
          if (typeof seg === "string" && seg.trim()) {
            imagesFolder = await getFolderId(drive, imagesFolder, seg.trim(), userEmail);
          }
        }
      } else {
        imagesFolder = await getFolderId(drive, imagesFolder, "MarkdownImages", userEmail);
        if (typeof subFolder === "string" && subFolder.trim()) {
          imagesFolder = await getFolderId(drive, imagesFolder, subFolder.trim(), userEmail);
        }
      }

      res.statusCode = 200;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ folderId: imagesFolder }));
      return;
    }

    const isTemplateFolderReq =
      body.type === "TEMPLATE" ||
      queryType === "TEMPLATE" ||
      rawPathname.includes("ensure-template-folder");

    // Handle TEMPLATE (서식관리: NAMU_Uploads -> 서식관리 -> {카테고리} -> {서식명})
    if (isTemplateFolderReq) {
      if (!requireStaffRole(res, authResult, ["admin"])) {
        return;
      }

      const rawCategory =
        typeof body.category === "string" ? body.category.trim() : "";
      const rawTemplateName =
        typeof body.templateName === "string" ? body.templateName.trim() : "";
      const safeCategory =
        rawCategory.replace(/[/\\?%*:|"<>]/g, "_").trim() || "Others";
      const safeTemplateName = rawTemplateName
        .replace(/[/\\?%*:|"<>]/g, "_")
        .trim();

      const { google } = await import("googleapis");
      const client = getOAuth2Client(google);
      const drive = google.drive({ version: "v3", auth: client });

      const rootFolder = await getFolderId(drive, null, "NAMU_Uploads", userEmail);
      const templatesRoot = await getFolderId(drive, rootFolder, "서식관리", userEmail);
      const catFolder = await getFolderId(drive, templatesRoot, safeCategory, userEmail);

      let targetFolderId = catFolder;
      if (safeTemplateName) {
        targetFolderId = await getFolderId(drive, catFolder, safeTemplateName, userEmail);
      }

      res.statusCode = 200;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ folderId: targetFolderId }));
      return;
    }

    const folderType =
      body.type ||
      (body.category === "업무톡톡" || category === "업무톡톡" || body.type === "TASK_GUIDE" || body.type === "GUIDE_POST"
        ? "TASK_GUIDE"
        : body.taskId || (body.serialNumber && !body.managementNo) || req.url?.includes("ensure-task-folder")
        ? "TASK"
        : body.managementNo
        ? "JOB_SEEKER"
        : (body.companyName || body.company || body.jobId)
        ? "JOB_COMPANY"
        : "CUSTOMER");

    // Handle TASK_GUIDE (업무톡톡: NAMU_Uploads -> 업무톡톡 -> {카테고리명} -> {YYMMDD_게시글명} -> 첨부파일 / 본문이미지)
    if (folderType === "TASK_GUIDE" || folderType === "GUIDE_POST" || category === "업무톡톡" || body.category === "업무톡톡" || body.guideCategory) {
      if (
        !requireAnyPermission(
          res,
          permCtx,
          [
            { menu: "task-guide", action: "create" },
            { menu: "task-guide", action: "edit" },
          ],
          "업무톡톡 폴더 생성 권한이 없습니다."
        )
      ) {
        return;
      }
      const rawCategory = body.guideCategory || (category !== "업무톡톡" ? category : "") || body.categoryName || body.category || "etc";
      const categoryName = normalizeGuideCategoryName(rawCategory);

      const rawTitle = (postTitle || title || taskFolder || userName || "게시글").trim();
      const rawDate = postDate || body.createdAt || body.date;
      const targetFolderName = buildGuidePostFolderName(rawTitle, rawDate);

      const existingFolderIds = body.existingFolderIds || body.driveFolders || {};
      const targetSubType = (body.targetSubType || body.subType || "ATTACHMENT").toUpperCase();

      const { google } = await import("googleapis");
      const client = getOAuth2Client(google);
      const drive = google.drive({ version: "v3", auth: client });

      // 1. Ensure root "NAMU_Uploads" and "업무톡톡" folders
      const rootFolder = await getFolderId(drive, null, "NAMU_Uploads", userEmail);
      const taskGuideFolder = await getFolderId(drive, rootFolder, "업무톡톡", userEmail);

      // 2. Ensure Category folder (e.g. "출입국(VISA)") under "업무톡톡"
      let categoryFolderId = existingFolderIds.categoryFolderId;
      if (!categoryFolderId || existingFolderIds.categoryName !== categoryName) {
        categoryFolderId = await getFolderId(drive, taskGuideFolder, categoryName, userEmail);
      } else {
        const isValid = await isFolderValid(drive, categoryFolderId);
        if (!isValid) {
          categoryFolderId = await getFolderId(drive, taskGuideFolder, categoryName, userEmail);
        }
      }

      // 3. Ensure Post folder (YYMMDD_게시글명) under Category folder
      let postFolderId = existingFolderIds.postFolderId || body.driveFolderId;
      if (postFolderId) {
        try {
          const folderMeta = await drive.files.get({
            fileId: postFolderId,
            fields: "id, name, parents, trashed",
            supportsAllDrives: true,
          });

          if (folderMeta.data && !folderMeta.data.trashed) {
            const currentParents: string[] = folderMeta.data.parents || [];
            
            // Check if post folder needs to be moved to the new category folder (Category Change)
            if (!currentParents.includes(categoryFolderId)) {
              console.log(`[ensure-folder] Moving post folder ${postFolderId} to category ${categoryName} (${categoryFolderId})`);
              await drive.files.update({
                fileId: postFolderId,
                addParents: categoryFolderId,
                removeParents: currentParents.join(","),
                fields: "id, parents",
                supportsAllDrives: true,
              });
            }

            // Check if post title changed (Title Change -> Rename folder)
            if (folderMeta.data.name !== targetFolderName) {
              console.log(`[ensure-folder] Renaming post folder ${postFolderId} from '${folderMeta.data.name}' to '${targetFolderName}'`);
              await drive.files.update({
                fileId: postFolderId,
                requestBody: { name: targetFolderName },
                fields: "id, name",
                supportsAllDrives: true,
              });
            }
          } else {
            postFolderId = null;
          }
        } catch (err: any) {
          console.warn(`[ensure-folder] Existing postFolderId ${postFolderId} check failed, recreating:`, err?.message || err);
          postFolderId = null;
        }
      }

      if (!postFolderId) {
        postFolderId = await getFolderId(drive, categoryFolderId, targetFolderName, userEmail);
      }

      // 4. Ensure Subfolders: "첨부파일" & "본문이미지" under Post folder
      let attachmentFolderId = existingFolderIds.attachmentFolderId;
      if (!attachmentFolderId || !(await isFolderValid(drive, attachmentFolderId))) {
        attachmentFolderId = await getFolderId(drive, postFolderId, "첨부파일", userEmail);
      }

      let contentImageFolderId = existingFolderIds.contentImageFolderId;
      if (!contentImageFolderId || !(await isFolderValid(drive, contentImageFolderId))) {
        contentImageFolderId = await getFolderId(drive, postFolderId, "본문이미지", userEmail);
      }

      // Determine target folder for this immediate upload request
      const primaryTargetFolderId = targetSubType === "CONTENT_IMAGE" ? contentImageFolderId : attachmentFolderId;
      const webViewLink = `https://drive.google.com/drive/folders/${postFolderId}`;

      const driveFolders = {
        categoryFolderId,
        categoryName,
        postFolderId,
        postFolderName: targetFolderName,
        attachmentFolderId,
        contentImageFolderId,
      };

      res.statusCode = 200;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({
        success: true,
        folderId: primaryTargetFolderId,
        targetFolderId: primaryTargetFolderId,
        categoryFolderId,
        categoryName,
        postFolderId,
        postFolderName: targetFolderName,
        attachmentFolderId,
        contentImageFolderId,
        driveFolders,
        webViewLink,
        driveFolderUrl: webViewLink,
      }));
      return;
    }

    // Optional legacy fallback for category/userName/taskFolder
    if (category && !customerId) {
      const { google } = await import("googleapis");
      const client = getOAuth2Client(google);
      const drive = google.drive({ version: "v3", auth: client });
      const rootFolder = await getFolderId(drive, null, "NAMU_Uploads", userEmail);
      const catFolder = await getFolderId(drive, rootFolder, category || "Others", userEmail);
      const userFolder = await getFolderId(drive, catFolder, userName || "Unknown", userEmail);
      let targetFolder = userFolder;
      if (taskFolder) {
        targetFolder = await getFolderId(drive, userFolder, taskFolder, userEmail);
      }
      res.statusCode = 200;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ folderId: targetFolder }));
      return;
    }

    // Handle JOB_COMPANY (구인회사 DB: NAMU_Uploads -> 구인회사DB -> 회사명)
    if (folderType === "JOB_COMPANY" || folderType === "COMPANY" || folderType === "DIRECT_JOB" || (body.companyName && !customerId)) {
      if (
        !requireAnyPermission(
          res,
          permCtx,
          [
            { menu: "immigration-tasks", action: "create" },
            { menu: "immigration-tasks", action: "edit" },
          ],
          "구인회사 폴더 생성 권한이 없습니다."
        )
      ) {
        return;
      }
      const companyName = (body.companyName || body.company || body.name || "구인회사").trim();
      const jobId = body.jobId || body.companyId || body.id || "";

      const { google } = await import("googleapis");
      const client = getOAuth2Client(google);
      const drive = google.drive({ version: "v3", auth: client });

      let db: any = null;
      try {
        db = await getLocalAdminDb();
      } catch (e) {
        console.warn("[ensure-folder] Firebase Admin not initialized:", e);
      }

      // 1. Ensure root "NAMU_Uploads" and "구인회사DB" folders
      const rootFolder = await getFolderId(drive, null, "NAMU_Uploads", userEmail);
      const companyDbFolder = await getFolderId(drive, rootFolder, "구인회사DB", userEmail);

      // 2. Look for existing company folder under "구인회사DB"
      const safeCompanyName = companyName.replace(/'/g, "\\'");
      const searchRes = await drive.files.list({
        q: `mimeType='application/vnd.google-apps.folder' and (name='${safeCompanyName}' or name contains '${safeCompanyName}') and '${companyDbFolder}' in parents and trashed=false`,
        fields: "files(id, name, webViewLink)",
        includeItemsFromAllDrives: true,
        supportsAllDrives: true,
        corpora: "allDrives",
      });

      let targetCompanyFolderId: string;
      let targetCompanyWebViewLink: string;

      if (searchRes.data.files && searchRes.data.files.length > 0) {
        const found = searchRes.data.files[0];
        targetCompanyFolderId = found.id;
        targetCompanyWebViewLink = found.webViewLink || `https://drive.google.com/drive/folders/${found.id}`;
      } else {
        const created = await drive.files.create({
          requestBody: {
            name: companyName,
            mimeType: "application/vnd.google-apps.folder",
            parents: [companyDbFolder],
          },
          fields: "id, webViewLink",
        });
        targetCompanyFolderId = created.data.id!;
        targetCompanyWebViewLink = created.data.webViewLink || `https://drive.google.com/drive/folders/${targetCompanyFolderId}`;

        if (userEmail && targetCompanyFolderId) {
          try {
            await drive.permissions.create({
              fileId: targetCompanyFolderId,
              requestBody: { role: "writer", type: "user", emailAddress: userEmail },
            });
          } catch (e) {}
        }
      }

      // 3. Update Firestore jobs document if jobId provided
      if (db && jobId) {
        const cleanJobId = jobId.replace("direct_", "");
        try {
          await db.collection("jobs").doc(cleanJobId).set({
            driveFolderId: targetCompanyFolderId,
            driveFolderName: companyName,
            driveFolderWebViewLink: targetCompanyWebViewLink,
          }, { merge: true });
        } catch (dbErr) {
          console.warn("[ensure-folder] Failed to update jobs driveFolderId:", dbErr);
        }
      }

      res.statusCode = 200;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({
        success: true,
        folderId: targetCompanyFolderId,
        driveFolderId: targetCompanyFolderId,
        driveFolderName: companyName,
        driveFolderWebViewLink: targetCompanyWebViewLink,
      }));
      return;
    }

    if (
      !requireAnyPermission(
        res,
        permCtx,
        folderType === "JOB_SEEKER"
          ? [
              { menu: "immigration-tasks", action: "create" },
              { menu: "immigration-tasks", action: "edit" },
              { menu: "task-list", action: "create" },
              { menu: "task-list", action: "edit" },
            ]
          : folderType === "TASK"
            ? [
                { menu: "task-list", action: "create" },
                { menu: "task-list", action: "edit" },
              ]
            : [
                { menu: "customer-list", action: "create" },
                { menu: "customer-list", action: "edit" },
                { menu: "task-list", action: "create" },
                { menu: "task-list", action: "edit" },
              ],
        "폴더 생성 권한이 없습니다."
      )
    ) {
      return;
    }

    if (!customerId) {
      res.statusCode = 400;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ error: "Missing customerId" }));
      return;
    }

    if (typeof customerId !== "string" || !customerId.trim() || customerId.includes("/")) {
      res.statusCode = 400;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ error: "Invalid customerId" }));
      return;
    }

    // 1. Initialize Firestore Admin DB first — never create a customer folder if DB is unavailable
    let db: any = null;
    let dbInitReason: string | null = null;
    try {
      db = await getLocalAdminDb();
      if (!db) {
        dbInitReason =
          lastAdminDbInitError ||
          "Firebase Admin 데이터베이스 연결을 초기화하지 못했습니다.";
      }
    } catch (e) {
      console.error("[ensure-folder] Firebase Admin not initialized:", e);
      dbInitReason = sanitizeErrorReason(
        e,
        "Firebase Admin 데이터베이스 연결 초기화 중 오류가 발생했습니다."
      );
    }

    if (!db) {
      console.error(
        "[ensure-folder] Aborting customer folder lookup/creation: Firestore Admin DB unavailable -",
        dbInitReason
      );
      res.statusCode = 503;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(
        JSON.stringify({
          error: `데이터베이스에 연결할 수 없어 고객 폴더를 생성하지 않았습니다. (${dbInitReason})`,
        })
      );
      return;
    }

    // 2. Fetch customer from Firestore before accessing or creating any Drive folders
    let existingDriveFolderId: string | null = null;
    let customerDocExists = false;
    let cData: any = {};
    try {
      const docRef = db.collection("customers").doc(customerId.trim());
      const docSnap = await docRef.get();
      if (docSnap.exists) {
        customerDocExists = true;
        cData = docSnap.data() || {};
        existingDriveFolderId = cData.driveFolderId || null;
      }
    } catch (dbErr) {
      console.error("[ensure-folder] Failed to fetch customer from Firestore:", dbErr);
      const reason = sanitizeErrorReason(
        dbErr,
        "고객 문서 조회 중 데이터베이스 오류가 발생했습니다."
      );
      res.statusCode = 503;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(
        JSON.stringify({
          error: `데이터베이스에서 고객 정보를 읽지 못해 새 고객 폴더를 생성하지 않았습니다. (${reason})`,
        })
      );
      return;
    }

    const { google } = await import("googleapis");
    const client = getOAuth2Client(google);
    const drive = google.drive({ version: "v3", auth: client });

    // 3. Ensure root and "고객문서" folders
    const rootFolder = await getFolderId(drive, null, "NAMU_Uploads", userEmail);
    const customerDocsFolder = await getFolderId(drive, rootFolder, "고객문서", userEmail);

    const mergedData = {
      ...cData,
      ...body,
    };

    const customerFolderName = buildCustomerFolderName(mergedData);
    let customerFolder = existingDriveFolderId;

    // Check if the existing driveFolderId is actually still present in Google Drive.
    // Transient Drive errors (network, auth, quota, 5xx) throw and return an error response
    // instead of resetting driveFolderId or creating a duplicate folder.
    if (customerFolder) {
      const folderStatus = await checkDriveFolderStatus(drive, customerFolder);
      if (folderStatus.status === "missing") {
        console.warn(`[ensure-folder] Customer driveFolderId ${customerFolder} is 404 or trashed. Resetting...`);
        customerFolder = null;
        if (db && customerDocExists) {
          try {
            await db.collection("customers").doc(customerId).update({
              driveFolderId: null,
              driveFolderWebViewLink: null,
              driveFolderName: null,
            });
          } catch (dbErr) {
            console.error("[ensure-folder] Failed to reset stale customer driveFolderId in Firestore:", dbErr);
          }
        }
      } else {
        // Existing folder is valid on Drive! Ensure folder name matches updated customerFolderName
        try {
          if (folderStatus.name && folderStatus.name !== customerFolderName) {
            await drive.files.update({
              fileId: customerFolder,
              requestBody: { name: customerFolderName },
              supportsAllDrives: true,
            });
            console.log(`[ensure-folder] Renamed existing customer folder ${customerFolder} from '${folderStatus.name}' to '${customerFolderName}'`);
          }
        } catch (rErr) {
          console.warn(`[ensure-folder] Could not update customer folder name on Drive:`, rErr);
        }
      }
    }

    if (!customerFolder) {
      // Exact folder name match only (no fuzzy name/phone fallback, no auto-merge of duplicate folders)
      const searchRes = await drive.files.list({
        q: `mimeType='application/vnd.google-apps.folder' and name='${customerFolderName.replace(/'/g, "\\'")}' and '${customerDocsFolder}' in parents and trashed=false`,
        fields: "files(id, name, webViewLink)",
        includeItemsFromAllDrives: true,
        supportsAllDrives: true,
        corpora: "allDrives",
      });

      const exactMatches: any[] = (searchRes.data.files || []).filter(
        (f: any) => f.name === customerFolderName
      );

      let reusableFolder: any = null;
      for (const candidate of exactMatches) {
        const ownedByAnother = await isDriveFolderOwnedByAnotherCustomer(
          db,
          candidate.id,
          customerId
        );
        if (!ownedByAnother) {
          reusableFolder = candidate;
          break;
        }
        console.log(
          `[ensure-folder] Skipping exact-match folder ${candidate.id} ('${candidate.name}') because another customer already uses it.`
        );
      }

      let customerWebViewLink: string | null = null;

      if (reusableFolder) {
        customerFolder = reusableFolder.id;
        customerWebViewLink =
          reusableFolder.webViewLink || `https://drive.google.com/drive/folders/${customerFolder}`;
      } else {
        // Create a dedicated new folder for this customer
        const folder = await drive.files.create({
          requestBody: {
            name: customerFolderName,
            mimeType: "application/vnd.google-apps.folder",
            parents: [customerDocsFolder],
          },
          fields: "id, webViewLink",
        });
        customerFolder = folder.data.id!;
        customerWebViewLink = folder.data.webViewLink || `https://drive.google.com/drive/folders/${customerFolder}`;

        if (userEmail && customerFolder) {
          try {
            await drive.permissions.create({
              fileId: customerFolder,
              requestBody: { role: "writer", type: "user", emailAddress: userEmail },
            });
          } catch (e) {}
        }
      }

      // customers 문서가 실제로 Firestore에 존재하는 경우에만 driveFolderId를 update.
      if (db && customerFolder && customerDocExists) {
        try {
          await db.collection("customers").doc(customerId).update({
            driveFolderId: customerFolder,
            driveFolderName: customerFolderName,
            driveFolderWebViewLink: customerWebViewLink || `https://drive.google.com/drive/folders/${customerFolder}`,
          });
        } catch (dbErr) {
          console.error("[ensure-folder] Failed to update customer driveFolderId:", dbErr);
        }
      }
    }

    // Branch A: JOB_SEEKER
    if (folderType === "JOB_SEEKER") {
      if (!managementNo) {
        res.statusCode = 400;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.end(JSON.stringify({ error: "Missing managementNo for JOB_SEEKER folder" }));
        return;
      }

      const jobseekerFolderName = buildJobSeekerFolderName(managementNo, mergedData);
      let jobseekerFolderId: string | null = null;
      let jobseekerWebViewLink: string | null = null;

      const searchJobseekerRes = await drive.files.list({
        q: `mimeType='application/vnd.google-apps.folder' and (name='${jobseekerFolderName.replace(/'/g, "\\'")}' or name contains '${managementNo.replace(/'/g, "\\'")}') and '${customerFolder}' in parents and trashed=false`,
        fields: "files(id, name, webViewLink)",
        includeItemsFromAllDrives: true,
        supportsAllDrives: true,
        corpora: "allDrives",
      });

      const matchedJsFolders = searchJobseekerRes.data.files || [];

      if (matchedJsFolders.length > 0) {
        const primaryFolder = matchedJsFolders.find((f: any) => f.name === jobseekerFolderName) || matchedJsFolders[0];
        jobseekerFolderId = primaryFolder.id!;
        jobseekerWebViewLink =
          primaryFolder.webViewLink ||
          `https://drive.google.com/drive/folders/${jobseekerFolderId}`;

        if (primaryFolder.name !== jobseekerFolderName) {
          try {
            await drive.files.update({
              fileId: jobseekerFolderId,
              requestBody: { name: jobseekerFolderName },
              supportsAllDrives: true,
            });
          } catch (e) {}
        }
      } else {
        const createdFolder = await drive.files.create({
          requestBody: {
            name: jobseekerFolderName,
            mimeType: "application/vnd.google-apps.folder",
            parents: [customerFolder],
          },
          fields: "id, name, webViewLink",
        });
        jobseekerFolderId = createdFolder.data.id!;
        jobseekerWebViewLink =
          createdFolder.data.webViewLink ||
          `https://drive.google.com/drive/folders/${jobseekerFolderId}`;

        if (userEmail && jobseekerFolderId) {
          try {
            await drive.permissions.create({
              fileId: jobseekerFolderId,
              requestBody: { role: "writer", type: "user", emailAddress: userEmail },
            });
          } catch (e) {}
        }
      }

      res.statusCode = 200;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(
        JSON.stringify({
          success: true,
          managementNo,
          customerId,
          driveFolderId: jobseekerFolderId,
          driveFolderName: jobseekerFolderName,
          driveFolderWebViewLink:
            jobseekerWebViewLink ||
            `https://drive.google.com/drive/folders/${jobseekerFolderId}`,
        })
      );
      return;
    }

    // Branch C: TASK
    if (folderType === "TASK") {
      const serialNumber = body.serialNumber || body.taskId || "";
      const taskId = body.taskId || null;
      const taskContent = body.taskContent || body.taskTitle || body.content || "";

      if (!customerId || !serialNumber) {
        res.statusCode = 400;
        res.setHeader("Content-Type", "application/json; charset=utf-8");
        res.end(JSON.stringify({ error: "Missing customerId or serialNumber" }));
        return;
      }

      const rawFolderName = taskContent ? `${serialNumber}_${taskContent}` : serialNumber;
      const cleanFolderName = rawFolderName
        .replace(/"/g, "")
        .replace(/[\/\\?*:<>|]/g, "_")
        .replace(/\s+/g, " ")
        .trim();

      let taskFolderId: string | null = null;
      let taskFolderWebViewLink: string | null = null;

      const searchTaskFolderRes = await drive.files.list({
        q: `mimeType='application/vnd.google-apps.folder' and (name='${cleanFolderName.replace(/'/g, "\\'")}' or name contains '${serialNumber.replace(/'/g, "\\'")}') and '${customerFolder}' in parents and trashed=false`,
        fields: "files(id, name, webViewLink)",
        includeItemsFromAllDrives: true,
        supportsAllDrives: true,
        corpora: "allDrives",
      });

      const matchedTaskFolders = searchTaskFolderRes.data.files || [];

      if (matchedTaskFolders.length > 0) {
        const primaryFolder = matchedTaskFolders.find((f: any) => f.name === cleanFolderName) || matchedTaskFolders[0];
        taskFolderId = primaryFolder.id!;
        taskFolderWebViewLink =
          primaryFolder.webViewLink ||
          `https://drive.google.com/drive/folders/${taskFolderId}`;

        if (primaryFolder.name !== cleanFolderName) {
          try {
            await drive.files.update({
              fileId: taskFolderId,
              requestBody: { name: cleanFolderName },
              supportsAllDrives: true,
            });
          } catch (e) {}
        }
      } else {
        const createdFolder = await drive.files.create({
          requestBody: {
            name: cleanFolderName,
            mimeType: "application/vnd.google-apps.folder",
            parents: [customerFolder],
          },
          fields: "id, name, webViewLink",
        });
        taskFolderId = createdFolder.data.id!;
        taskFolderWebViewLink =
          createdFolder.data.webViewLink ||
          `https://drive.google.com/drive/folders/${taskFolderId}`;

        if (userEmail && taskFolderId) {
          try {
            await drive.permissions.create({
              fileId: taskFolderId,
              requestBody: { role: "writer", type: "user", emailAddress: userEmail },
            });
          } catch (e) {}
        }
      }

      if (db && taskId && taskFolderId) {
        try {
          await db.collection("tasks").doc(taskId).set(
            {
              driveFolderId: taskFolderId,
              driveFolderWebViewLink:
                taskFolderWebViewLink ||
                `https://drive.google.com/drive/folders/${taskFolderId}`,
              driveFolderName: cleanFolderName,
            },
            { merge: true }
          );
        } catch (dbErr) {
          console.error("[ensure-folder] Failed to update tasks collection driveFolderId:", dbErr);
        }
      }

      res.statusCode = 200;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(
        JSON.stringify({
          success: true,
          serialNumber,
          customerId,
          taskId,
          folderId: taskFolderId,
          driveFolderId: taskFolderId,
          folderName: cleanFolderName,
          driveFolderName: cleanFolderName,
          webViewLink:
            taskFolderWebViewLink ||
            `https://drive.google.com/drive/folders/${taskFolderId}`,
          driveFolderWebViewLink:
            taskFolderWebViewLink ||
            `https://drive.google.com/drive/folders/${taskFolderId}`,
        })
      );
      return;
    }

    // Branch B: CUSTOMER
    // Only ensure "공통서류" subfolder (do not create 여권/외국인등록증/기타)
    const commonFolder = await getFolderId(drive, customerFolder, "공통서류", userEmail);

    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(
      JSON.stringify({
        success: true,
        customerId,
        folderId: customerFolder,
        driveFolderId: customerFolder,
        driveFolderName: customerFolderName,
        subfolders: {
          passport: commonFolder,
          alien_registration_card: commonFolder,
          common: commonFolder,
          etc: commonFolder,
        },
      })
    );
  } catch (error: any) {
    console.error("[ensure-folder] Error:", error?.response?.data || error?.message || error);
    const message = error?.response?.data?.error?.message || error?.message || "Unknown Drive error";
    res.statusCode = error?.response?.status || 500;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ error: message }));
  }
}
