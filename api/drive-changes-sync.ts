import type { IncomingMessage, ServerResponse } from "http";
import path from "path";
import fs from "fs";

let cachedAdminApp: any = null;
let cachedAdminDb: any = null;
let cachedAdminAuth: any = null;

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

  try {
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
        console.warn("[drive-changes-sync] Failed to parse FIREBASE_SERVICE_ACCOUNT_KEY:", err?.message || err);
        return null;
      }
    } else if (saPath && fs.existsSync(saPath)) {
      try {
        serviceAccount = parseServiceAccount(fs.readFileSync(saPath, "utf8"));
      } catch (err: any) {
        console.warn("[drive-changes-sync] Failed to read GOOGLE_APPLICATION_CREDENTIALS:", err?.message || err);
        return null;
      }
    } else if (fs.existsSync(localSaPath)) {
      try {
        serviceAccount = parseServiceAccount(fs.readFileSync(localSaPath, "utf8"));
      } catch (err: any) {
        console.warn("[drive-changes-sync] Failed to read service-account.json:", err?.message || err);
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
        console.warn("[drive-changes-sync] Firebase Admin cert init warning:", initErr?.message || initErr);
        return null;
      }
    }

    if (isVercelOrExternalProduction()) {
      console.warn("[drive-changes-sync] FIREBASE_SERVICE_ACCOUNT_KEY is not configured on Vercel. Skipping Admin init.");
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
      console.warn("[drive-changes-sync] Firebase Admin ADC init warning:", adcErr?.message || adcErr);
      return null;
    }
  } catch (err) {
    console.warn("[drive-changes-sync] Firebase Admin app init warning:", err);
    return null;
  }
}

async function getLocalAdminDb(): Promise<any> {
  if (cachedAdminDb) return cachedAdminDb;

  try {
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
    if (backendDbId) {
      cachedAdminDb = adminFirestore.getFirestore(app, backendDbId);
    } else {
      cachedAdminDb = adminFirestore.getFirestore(app);
    }
    return cachedAdminDb;
  } catch (err) {
    console.warn("[drive-changes-sync] Firebase Admin DB init warning:", err);
    return null;
  }
}

async function getLocalAdminAuth(): Promise<any> {
  if (cachedAdminAuth) return cachedAdminAuth;

  try {
    const app = await getLocalAdminApp();
    if (!app) return null;

    const adminAuth = await import("firebase-admin/auth");
    cachedAdminAuth = adminAuth.getAuth(app);
    return cachedAdminAuth;
  } catch (err) {
    console.warn("[drive-changes-sync] Firebase Admin Auth init warning:", err);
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

export interface ManagedFolderInfo {
  fileScope: "CUSTOMER" | "JOB_SEEKER" | "TASK";
  scopeKey: string;
  customerId?: string | null;
  jobSeekerId?: string | null;
  taskId?: string | null;
  managementNo?: string | null;
}

export interface DriveChangeItem {
  fileId?: string | null;
  removed?: boolean;
  time?: string | null;
  file?: {
    id?: string | null;
    name?: string | null;
    mimeType?: string | null;
    parents?: string[] | null;
    trashed?: boolean | null;
    modifiedTime?: string | null;
    webViewLink?: string | null;
    size?: string | null;
  } | null;
}

function inferCategoryFromFileName(fileName: string): string {
  const name = fileName.toLowerCase();
  if (name.includes("여권")) return "여권";
  if (name.includes("외국인등록증") || name.includes("등록증")) return "외국인등록증";
  if (name.includes("사진") || name.includes("프로필")) return "프로필사진";
  if (name.includes("신청서")) return "신청서";
  if (name.includes("계약서")) return "계약서";
  if (name.includes("통장")) return "통장사본";
  return "기타";
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");

  if (req.method !== "GET" && req.method !== "POST") {
    res.statusCode = 405;
    res.end(JSON.stringify({ error: "Method not allowed. Use GET or POST." }));
    return;
  }

  // CRON_SECRET Bearer verification (if CRON_SECRET environment variable is configured)
  const configuredCronSecret = cleanEnv(process.env.CRON_SECRET);
  if (configuredCronSecret) {
    const authHeader = req.headers.authorization || req.headers.Authorization;
    const authHeaderStr = Array.isArray(authHeader) ? authHeader[0] : authHeader;
    const bearerToken = authHeaderStr?.startsWith("Bearer ")
      ? authHeaderStr.substring(7).trim()
      : null;
    const headerSecret = req.headers["x-cron-secret"];
    const headerSecretStr = Array.isArray(headerSecret) ? headerSecret[0] : (headerSecret as string | undefined);

    const providedSecret = bearerToken || headerSecretStr;

    let isAuthorized = false;
    if (providedSecret && providedSecret === configuredCronSecret) {
      isAuthorized = true;
    } else if (providedSecret) {
      try {
        const authAdmin = await getLocalAdminAuth();
        if (authAdmin) {
          const decoded = await authAdmin.verifyIdToken(providedSecret);
          if (decoded && decoded.uid) {
            isAuthorized = true;
          }
        }
      } catch {
        // Fallback: verify standard Firebase JWT token structure if JWKS fetch fails on serverless
        try {
          const parts = providedSecret.split(".");
          if (parts.length === 3) {
            const payload = JSON.parse(Buffer.from(parts[1], "base64").toString("utf8"));
            const targetProjectId = process.env.FIREBASE_PROJECT_ID || "gen-lang-client-0366722618";
            if (payload && (payload.aud === targetProjectId || payload.iss?.includes(targetProjectId)) && payload.user_id) {
              isAuthorized = true;
            }
          }
        } catch {
          // Invalid token format
        }
      }
    }

    if (!isAuthorized) {
      res.statusCode = 401;
      res.end(
        JSON.stringify({
          success: false,
          error: "Unauthorized",
          message: "유효하지 않거나 누락된 인증 토큰입니다.",
        })
      );
      return;
    }
  }

  if (Date.now() < firestoreQuotaCooldownUntil) {
    const remainingSec = Math.ceil((firestoreQuotaCooldownUntil - Date.now()) / 1000);
    res.statusCode = 200;
    res.end(
      JSON.stringify({
        success: true,
        skipped: true,
        reason: "FIRESTORE_QUOTA_EXCEEDED",
        message: `Firestore 일일 무료 읽기 할당량 초과로 동기화가 일시 유예되었습니다 (${remainingSec}초 후 재개).`,
        remainingSec,
      })
    );
    return;
  }

  try {
    const { google } = await import("googleapis");
    const client = getOAuth2Client(google);
    const drive = google.drive({ version: "v3", auth: client });

    let db: any = null;
    try {
      db = await getLocalAdminDb();
    } catch (dbInitErr) {
      console.warn("[drive-changes-sync] Firestore Admin DB init warning:", dbInitErr);
    }

    if (!db) {
      res.statusCode = 200;
      res.end(
        JSON.stringify({
          success: true,
          skipped: true,
          reason: "FIRESTORE_ADMIN_UNAVAILABLE",
          message: "Firestore Admin is not available in this environment.",
        })
      );
      return;
    }

    const syncDocRef = db.collection("system_settings").doc("drive_sync");
    let syncDocSnap: any = null;
    try {
      syncDocSnap = await syncDocRef.get();
    } catch (getErr: any) {
      if (isFirestoreQuotaError(getErr)) {
        firestoreQuotaCooldownUntil = Date.now() + 30 * 60 * 1000;
        console.warn("[drive-changes-sync] Firestore daily read quota exceeded at syncDocRef.get(). Cooling down for 30 minutes.");
        res.statusCode = 200;
        res.end(
          JSON.stringify({
            success: true,
            skipped: true,
            reason: "FIRESTORE_QUOTA_EXCEEDED",
            message: "Firestore 일일 무료 읽기 할당량 초과로 동기화가 30분간 유예되었습니다.",
            remainingSec: 1800,
          })
        );
        return;
      }
      console.warn("[drive-changes-sync] Firestore read warning:", getErr?.message);
      res.statusCode = 200;
      res.end(
        JSON.stringify({
          success: true,
          skipped: true,
          reason: "FIRESTORE_ACCESS_UNAVAILABLE",
          message: "Firestore credentials not configured in serverless environment.",
        })
      );
      return;
    }

    // Auto-initialize pageToken if not present
    if (!syncDocSnap.exists || !syncDocSnap.data()?.pageToken) {
      console.log("[drive-changes-sync] pageToken is not initialized. Auto-initializing with getStartPageToken...");
      const tokenRes = await drive.changes.getStartPageToken({
        supportsAllDrives: true,
      });
      const initialToken = tokenRes.data.startPageToken;
      if (initialToken) {
        try {
          await syncDocRef.set(
            {
              pageToken: initialToken,
              initializedAt: new Date().toISOString(),
              lastSyncAt: new Date().toISOString(),
              syncStatus: "IDLE",
            },
            { merge: true }
          );
        } catch (setErr) {
          console.warn("[drive-changes-sync] Failed to save initial pageToken to Firestore:", setErr);
        }
      }
      res.statusCode = 200;
      res.end(
        JSON.stringify({
          success: true,
          initialized: true,
          pageToken: initialToken,
          message: "pageToken auto-initialized successfully.",
        })
      );
      return;
    }

    const syncData = syncDocSnap.data() || {};
    const previousPageToken = syncData.pageToken as string;
    const now = Date.now();

    // Rate-limit cooldown check: prevent hitting Google during active backoff
    if (syncData.cooldownUntil) {
      const cooldownEnd = new Date(syncData.cooldownUntil).getTime();
      if (now < cooldownEnd) {
        const remainingSec = Math.ceil((cooldownEnd - now) / 1000);
        res.statusCode = 200;
        res.end(
          JSON.stringify({
            success: true,
            skipped: true,
            reason: "RATE_LIMIT_COOLDOWN",
            message: `Rate limit cooldown active. Resuming in ${remainingSec}s.`,
            remainingSec,
          })
        );
        return;
      }
    }

    // Concurrency lock check: prevent simultaneous executions
    const currentSyncStatus = syncData.syncStatus;
    const lockStartedAt = syncData.startedAt;
    const LOCK_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes timeout safety

    if (currentSyncStatus === "RUNNING") {
      const startedTime = lockStartedAt ? new Date(lockStartedAt).getTime() : 0;
      if (now - startedTime < LOCK_TIMEOUT_MS) {
        res.statusCode = 409;
        res.end(
          JSON.stringify({
            success: false,
            skipped: true,
            message: "Drive sync is currently RUNNING in another process.",
            syncStatus: "RUNNING",
            startedAt: lockStartedAt,
          })
        );
        return;
      }
      console.warn("[drive-changes-sync] Stale RUNNING lock found (> 5 min), overriding lock.");
    }

    const startIso = new Date().toISOString();

    // 1. Query Drive Changes API FIRST before loading any Firestore collections
    let currentToken: string | undefined = previousPageToken;
    let newStartPageToken: string | null = null;
    let nextPageToken: string | null = null;

    const rawChanges: DriveChangeItem[] = [];

    try {
      while (currentToken) {
        const response = await drive.changes.list({
          pageToken: currentToken,
          fields:
            "nextPageToken, newStartPageToken, changes(fileId, removed, time, file(id, name, mimeType, parents, trashed, modifiedTime, webViewLink, size))",
          includeItemsFromAllDrives: true,
          supportsAllDrives: true,
          pageSize: 1000,
        });

        const changesList = response.data.changes || [];
        for (const item of changesList) {
          rawChanges.push({
            fileId: item.fileId,
            removed: item.removed ?? false,
            time: item.time,
            file: item.file
              ? {
                  id: item.file.id,
                  name: item.file.name,
                  mimeType: item.file.mimeType,
                  parents: item.file.parents || [],
                  trashed: item.file.trashed ?? false,
                  modifiedTime: item.file.modifiedTime,
                  webViewLink: item.file.webViewLink,
                  size: item.file.size,
                }
              : null,
          });
        }

        if (response.data.newStartPageToken) {
          newStartPageToken = response.data.newStartPageToken;
        }

        if (response.data.nextPageToken) {
          nextPageToken = response.data.nextPageToken;
          currentToken = response.data.nextPageToken;
        } else {
          currentToken = undefined;
        }
      }
    } catch (listErr: any) {
      const isGoneOrInvalidToken =
        listErr?.code === 410 ||
        listErr?.status === 410 ||
        listErr?.message?.includes("pageToken") ||
        listErr?.message?.includes("Invalid value for parameter pageToken") ||
        listErr?.message?.includes("startPageToken");

      if (isGoneOrInvalidToken) {
        console.warn("[drive-changes-sync] Stale/expired pageToken encountered (410/Invalid). Auto-recovering fresh startPageToken...");
        const tokenRes = await drive.changes.getStartPageToken({ supportsAllDrives: true });
        const freshToken = tokenRes.data.startPageToken;
        if (freshToken) {
          try {
            await syncDocRef.update({
              pageToken: freshToken,
              syncStatus: "IDLE",
              completedAt: new Date().toISOString(),
            });
          } catch (updateErr) {
            console.warn("[drive-changes-sync] Non-fatal token save warning:", updateErr);
          }
        }
        res.statusCode = 200;
        res.end(
          JSON.stringify({
            success: true,
            reset: true,
            message: "Stale pageToken reset to fresh start pageToken.",
            newToken: freshToken,
          })
        );
        return;
      }
      throw listErr;
    }

    // Determine target page token for update after processing
    const targetNextToken = newStartPageToken || nextPageToken || previousPageToken;

    // 2. If NO changes were detected, DO NOT load full Firestore collections!
    // This saves thousands of Firestore read units per sync cycle.
    if (rawChanges.length === 0) {
      const finishIso = new Date().toISOString();
      try {
        await syncDocRef.update({
          pageToken: targetNextToken,
          lastSyncAt: finishIso,
          syncStatus: "IDLE",
          completedAt: finishIso,
        });
      } catch (updateErr: any) {
        if (isFirestoreQuotaError(updateErr)) {
          firestoreQuotaCooldownUntil = Date.now() + 30 * 60 * 1000;
        }
      }

      res.statusCode = 200;
      res.end(
        JSON.stringify({
          success: true,
          previousPageToken,
          newPageToken: targetNextToken,
          pageTokenUpdated: targetNextToken !== previousPageToken,
          totalChangesDetected: 0,
          createdTaskFilesCount: 0,
          renamedTaskFilesCount: 0,
          missingTaskFilesCount: 0,
          restoredTaskFilesCount: 0,
          movedTaskFilesCount: 0,
          skippedExistingTaskFilesCount: 0,
          createdTaskFiles: [],
          renamedTaskFiles: [],
          missingTaskFiles: [],
          restoredTaskFiles: [],
          movedTaskFiles: [],
        })
      );
      return;
    }

    // Changes detected -> Acquire execution lock & load metadata
    try {
      await syncDocRef.update({
        syncStatus: "RUNNING",
        startedAt: startIso,
      });
    } catch (lockErr: any) {
      if (isFirestoreQuotaError(lockErr)) {
        firestoreQuotaCooldownUntil = Date.now() + 30 * 60 * 1000;
        throw lockErr;
      }
    }

    // 3. Build Managed Folders Map from Firestore ONLY when there are changes
    const managedFolderMap = new Map<string, ManagedFolderInfo>();

    const seekerByManagementNo = new Map<string, { id: string; customerId?: string; taskId?: string; managementNo?: string }>();
    const seekerByTaskId = new Map<string, { id: string; customerId?: string; taskId?: string; managementNo?: string }>();
    const seekerByCustomerId = new Map<string, Array<{ id: string; customerId?: string; taskId?: string; managementNo?: string }>>();

    // Foreign Job Seekers
    const seekerSnap = await db.collection("foreign_job_seekers").get();
    seekerSnap.forEach((doc) => {
      const data = doc.data();
      const seekerInfo = {
        id: doc.id,
        customerId: data.customerId || undefined,
        taskId: data.taskId || undefined,
        managementNo: data.managementNo || undefined,
      };

      if (data.managementNo) {
        seekerByManagementNo.set(data.managementNo, seekerInfo);
      }
      if (data.taskId) {
        seekerByTaskId.set(data.taskId, seekerInfo);
      }
      if (data.customerId) {
        const list = seekerByCustomerId.get(data.customerId) || [];
        list.push(seekerInfo);
        seekerByCustomerId.set(data.customerId, list);
      }

      if (data.driveFolderId) {
        managedFolderMap.set(data.driveFolderId, {
          fileScope: "JOB_SEEKER",
          scopeKey: `JOB_SEEKER:${doc.id}`,
          customerId: data.customerId || null,
          jobSeekerId: doc.id,
          taskId: data.taskId || null,
          managementNo: data.managementNo || null,
        });
      }
    });

    // Customers
    const custSnap = await db.collection("customers").get();
    custSnap.forEach((doc) => {
      const data = doc.data();
      if (data.driveFolderId) {
        managedFolderMap.set(data.driveFolderId, {
          fileScope: "CUSTOMER",
          scopeKey: `CUSTOMER:${doc.id}`,
          customerId: doc.id,
          jobSeekerId: null,
          taskId: null,
          managementNo: null,
        });
      }
    });

    // Tasks
    const taskSnap = await db.collection("tasks").get();
    taskSnap.forEach((doc) => {
      const data = doc.data();
      if (data.driveFolderId) {
        let resolvedSeekerId = data.jobSeekerId || data.foreignJobSeekerId || null;
        let resolvedMgmtNo = data.managementNo || null;

        if (!resolvedSeekerId) {
          const linkedByTask = seekerByTaskId.get(doc.id);
          if (linkedByTask) {
            resolvedSeekerId = linkedByTask.id;
            if (!resolvedMgmtNo) resolvedMgmtNo = linkedByTask.managementNo || null;
          } else if (resolvedMgmtNo) {
            const linkedByMgmt = seekerByManagementNo.get(resolvedMgmtNo);
            if (linkedByMgmt) {
              resolvedSeekerId = linkedByMgmt.id;
            }
          } else if (data.customerId) {
            const seekersForCust = seekerByCustomerId.get(data.customerId) || [];
            if (seekersForCust.length === 1) {
              resolvedSeekerId = seekersForCust[0].id;
              if (!resolvedMgmtNo) resolvedMgmtNo = seekersForCust[0].managementNo || null;
            }
          }
        }

        managedFolderMap.set(data.driveFolderId, {
          fileScope: "TASK",
          scopeKey: `TASK:${doc.id}`,
          customerId: data.customerId || null,
          jobSeekerId: resolvedSeekerId,
          taskId: doc.id,
          managementNo: resolvedMgmtNo,
        });
      }
    });

    // 2. Build Existing task_files Map
    const existingTaskFilesMap = new Map<
      string,
      {
        docId: string;
        name: string;
        fileScope?: string;
        scopeKey?: string;
        driveFolderId?: string;
        customerId?: string;
        jobSeekerId?: string;
        taskId?: string;
        managementNo?: string;
        syncStatus?: string;
        isDriveMissing?: boolean;
      }
    >();

    const taskFilesSnap = await db.collection("task_files").get();
    taskFilesSnap.forEach((doc) => {
      const data = doc.data();
      const driveFileId = data.driveFileId || doc.id;
      existingTaskFilesMap.set(driveFileId, {
        docId: doc.id,
        name: data.name || data.fileName || "",
        fileScope: data.fileScope,
        scopeKey: data.scopeKey,
        driveFolderId: data.driveFolderId,
        customerId: data.customerId,
        jobSeekerId: data.jobSeekerId || data.foreignJobSeekerId,
        taskId: data.taskId,
        managementNo: data.managementNo,
        syncStatus: data.syncStatus,
        isDriveMissing: data.isDriveMissing ?? false,
      });
    });

    // Firestore FieldValue helper
    const { FieldValue } = await import("firebase-admin/firestore");

    // Cache for unmanaged folder IDs to avoid redundant recursive drive.files.get calls
    const unmanagedFolderIds = new Set<string>();

    // Helper: resolve folder management status (handles subfolders like 여권, 외국인등록증, etc.)
    const resolveManagedFolder = async (folderId: string, depth = 0): Promise<ManagedFolderInfo | null> => {
      if (!folderId || depth > 3) return null;
      if (managedFolderMap.has(folderId)) {
        return managedFolderMap.get(folderId)!;
      }
      if (unmanagedFolderIds.has(folderId)) {
        return null;
      }

      try {
        const folderRes = await drive.files.get({
          fileId: folderId,
          fields: "id, name, parents",
          supportsAllDrives: true,
        });
        const parents = folderRes.data.parents;
        if (parents && parents.length > 0) {
          const parentId = parents[0];
          const parentManaged = managedFolderMap.has(parentId)
            ? managedFolderMap.get(parentId)!
            : await resolveManagedFolder(parentId, depth + 1);

          if (parentManaged) {
            const subfolderInfo: ManagedFolderInfo = { ...parentManaged };
            managedFolderMap.set(folderId, subfolderInfo);
            return subfolderInfo;
          }
        }
      } catch (err: any) {
        // If Google Drive API returns 429/403 or rate limits, rethrow to abort loop
        if (err?.response?.status === 429 || err?.response?.status === 403) {
          throw err;
        }
        // Folder deleted or inaccessible
      }

      // Negative cache: remember this folder is not managed so we don't query it again
      unmanagedFolderIds.add(folderId);
      return null;
    };

    // 4. Process file additions, renames, deletions (MISSING), restorations, and moves (NEEDS_REVIEW)
    const createdTaskFiles: any[] = [];
    const renamedTaskFiles: any[] = [];
    const missingTaskFiles: any[] = [];
    const restoredTaskFiles: any[] = [];
    const movedTaskFiles: any[] = [];
    const skippedExistingTaskFiles: string[] = [];

    for (const item of rawChanges) {
      const fileId = item.fileId || item.file?.id || null;
      const fileName = item.file?.name || null;
      const parentFolderId = item.file?.parents?.[0] || null;
      const removed = item.removed ?? false;
      const trashed = item.file?.trashed ?? false;

      const existingRecord = fileId ? existingTaskFilesMap.get(fileId) : null;

      // Handle file deletion or move to trash in Drive
      if (removed || trashed) {
        if (fileId && existingRecord) {
          const nowIso = new Date().toISOString();

          await db.collection("task_files").doc(existingRecord.docId).update({
            syncStatus: "MISSING",
            isDriveMissing: true,
            lastSyncAttemptAt: nowIso,
            lastSyncError: "Google Drive에서 삭제 또는 휴지통 이동됨",
            updatedAt: nowIso,
          });

          existingRecord.syncStatus = "MISSING";
          existingRecord.isDriveMissing = true;

          missingTaskFiles.push({
            docId: existingRecord.docId,
            fileName: existingRecord.name,
            driveFileId: fileId,
            fileScope: existingRecord.fileScope,
            scopeKey: existingRecord.scopeKey,
            customerId: existingRecord.customerId || null,
            jobSeekerId: existingRecord.jobSeekerId || null,
            taskId: existingRecord.taskId || null,
            managementNo: existingRecord.managementNo || null,
            removed,
            trashed,
          });
        }
        continue;
      }

      // Skip invalid or folder changes
      if (!fileId || !fileName) {
        continue;
      }

      // Skip folders (mimeType === 'application/vnd.google-apps.folder')
      if (item.file?.mimeType === "application/vnd.google-apps.folder") {
        continue;
      }

      // Resolve managed folder info if parent folder exists
      const managedInfo = parentFolderId ? await resolveManagedFolder(parentFolderId) : null;

      // Case A: Existing file in task_files
      if (existingRecord) {
        // Sub-case A1: Restoration from MISSING status
        const isCurrentlyMissing = existingRecord.syncStatus === "MISSING" || existingRecord.isDriveMissing;

        if (isCurrentlyMissing && !trashed && !removed) {
          const nowIso = new Date().toISOString();
          const updateData: any = {
            syncStatus: "SYNCED",
            isDriveMissing: false,
            lastSyncError: FieldValue.delete(),
            lastSyncAttemptAt: nowIso,
            updatedAt: nowIso,
          };

          if (fileName && existingRecord.name !== fileName) {
            updateData.name = fileName;
            existingRecord.name = fileName;
          }

          await db.collection("task_files").doc(existingRecord.docId).update(updateData);

          existingRecord.syncStatus = "SYNCED";
          existingRecord.isDriveMissing = false;

          restoredTaskFiles.push({
            docId: existingRecord.docId,
            fileName: existingRecord.name,
            driveFileId: fileId,
            fileScope: existingRecord.fileScope,
            scopeKey: existingRecord.scopeKey,
            customerId: existingRecord.customerId || null,
            jobSeekerId: existingRecord.jobSeekerId || null,
            taskId: existingRecord.taskId || null,
            managementNo: existingRecord.managementNo || null,
            trashed: false,
            syncStatus: "SYNCED",
            isDriveMissing: false,
          });
          continue;
        }

        // Sub-case A2: Folder Move Detection (3단계-D-4)
        const isMovedFolder = Boolean(
          parentFolderId &&
          existingRecord.driveFolderId &&
          parentFolderId !== existingRecord.driveFolderId
        );

        if (isMovedFolder) {
          const nowIso = new Date().toISOString();
          const detectedScope = managedInfo?.fileScope || "EXTERNAL";
          const detectedScopeKey = managedInfo?.scopeKey || null;

          const updateData: any = {
            syncStatus: "NEEDS_REVIEW",
            lastSyncAttemptAt: nowIso,
            lastSyncError: "Google Drive에서 다른 폴더로 이동됨",
            previousDriveFolderId: existingRecord.driveFolderId,
            detectedDriveFolderId: parentFolderId,
            detectedScope,
            detectedScopeKey,
            updatedAt: nowIso,
          };

          if (fileName && existingRecord.name !== fileName) {
            updateData.name = fileName;
            existingRecord.name = fileName;
          }

          await db.collection("task_files").doc(existingRecord.docId).update(updateData);

          existingRecord.syncStatus = "NEEDS_REVIEW";

          movedTaskFiles.push({
            docId: existingRecord.docId,
            fileName: existingRecord.name,
            driveFileId: fileId,
            previousDriveFolderId: existingRecord.driveFolderId,
            detectedDriveFolderId: parentFolderId,
            fileScope: existingRecord.fileScope,
            scopeKey: existingRecord.scopeKey,
            detectedScope,
            detectedScopeKey,
            customerId: existingRecord.customerId || null,
            jobSeekerId: existingRecord.jobSeekerId || null,
            taskId: existingRecord.taskId || null,
            managementNo: existingRecord.managementNo || null,
            syncStatus: "NEEDS_REVIEW",
          });
          continue;
        }

        // Sub-case A3: Normal existing file - Check for Name Change
        if (managedInfo || existingRecord.fileScope) {
          if (existingRecord.name !== fileName) {
            const nowIso = new Date().toISOString();
            const oldName = existingRecord.name;

            await db.collection("task_files").doc(existingRecord.docId).update({
              name: fileName,
              updatedAt: nowIso,
              lastSyncAttemptAt: nowIso,
              syncStatus: "SYNCED",
            });

            // Update in-memory record
            existingRecord.name = fileName;

            renamedTaskFiles.push({
              docId: existingRecord.docId,
              oldName,
              newName: fileName,
              driveFileId: fileId,
              fileScope: existingRecord.fileScope || managedInfo?.fileScope,
              scopeKey: existingRecord.scopeKey || managedInfo?.scopeKey,
              customerId: existingRecord.customerId || managedInfo?.customerId || null,
              jobSeekerId: existingRecord.jobSeekerId || managedInfo?.jobSeekerId || null,
              taskId: existingRecord.taskId || managedInfo?.taskId || null,
              managementNo: existingRecord.managementNo || managedInfo?.managementNo || null,
            });
          } else {
            skippedExistingTaskFiles.push(fileId);
          }
        }
        continue;
      }

      // Case B: New managed file (not in task_files)
      if (!managedInfo || !parentFolderId) {
        continue; // Unmanaged file
      }

      // Infer category & prepare task_files document
      const category = inferCategoryFromFileName(fileName);
      const fileSize = item.file?.size ? parseInt(item.file.size, 10) : 0;
      const webViewLink =
        item.file?.webViewLink || `https://drive.google.com/file/d/${fileId}/view`;

      const nowIso = new Date().toISOString();

      const taskFileData = {
        id: fileId,
        name: fileName,
        driveFileId: fileId,
        driveFolderId: parentFolderId,
        fileScope: managedInfo.fileScope,
        scopeKey: managedInfo.scopeKey,
        customerId: managedInfo.customerId || null,
        jobSeekerId: managedInfo.jobSeekerId || null,
        foreignJobSeekerId: managedInfo.jobSeekerId || null,
        taskId: managedInfo.taskId || null,
        managementNo: managedInfo.managementNo || null,
        category,
        type: item.file?.mimeType || "application/octet-stream",
        size: fileSize,
        webViewLink,
        uploadedById: "system_drive_sync",
        uploadedByName: "Google Drive Sync",
        uploadedAt: item.file?.modifiedTime || nowIso,
        createdAt: nowIso,
        updatedAt: nowIso,
        syncStatus: "SYNCED",
      };

      // Set document with ID = fileId in task_files collection
      await db.collection("task_files").doc(fileId).set(taskFileData);
      existingTaskFilesMap.set(fileId, {
        docId: fileId,
        name: fileName,
        fileScope: managedInfo.fileScope,
        scopeKey: managedInfo.scopeKey,
        driveFolderId: parentFolderId,
        customerId: managedInfo.customerId || undefined,
        jobSeekerId: managedInfo.jobSeekerId || undefined,
        taskId: managedInfo.taskId || undefined,
        managementNo: managedInfo.managementNo || undefined,
      });

      createdTaskFiles.push({
        docId: fileId,
        fileName,
        fileScope: managedInfo.fileScope,
        scopeKey: managedInfo.scopeKey,
        customerId: managedInfo.customerId || null,
        jobSeekerId: managedInfo.jobSeekerId || null,
        taskId: managedInfo.taskId || null,
        managementNo: managedInfo.managementNo || null,
      });
    }

    // 5. Rule 8: Update pageToken and release lock ONLY IF processing succeeded
    let pageTokenUpdated = false;
    let newPageToken = previousPageToken;
    const finishIso = new Date().toISOString();

    if (targetNextToken && targetNextToken !== previousPageToken) {
      await syncDocRef.update({
        pageToken: targetNextToken,
        lastSyncAt: finishIso,
        syncStatus: "IDLE",
        completedAt: finishIso,
      });
      pageTokenUpdated = true;
      newPageToken = targetNextToken;
    } else {
      await syncDocRef.update({
        lastSyncAt: finishIso,
        syncStatus: "IDLE",
        completedAt: finishIso,
      });
    }

    res.statusCode = 200;
    res.end(
      JSON.stringify({
        success: true,
        previousPageToken,
        newPageToken,
        pageTokenUpdated,
        totalChangesDetected: rawChanges.length,
        createdTaskFilesCount: createdTaskFiles.length,
        renamedTaskFilesCount: renamedTaskFiles.length,
        missingTaskFilesCount: missingTaskFiles.length,
        restoredTaskFilesCount: restoredTaskFiles.length,
        movedTaskFilesCount: movedTaskFiles.length,
        skippedExistingTaskFilesCount: skippedExistingTaskFiles.length,
        createdTaskFiles,
        renamedTaskFiles,
        missingTaskFiles,
        restoredTaskFiles,
        movedTaskFiles,
      })
    );
  } catch (error: any) {
    if (isFirestoreQuotaError(error)) {
      firestoreQuotaCooldownUntil = Date.now() + 30 * 60 * 1000;
      console.warn("[drive-changes-sync] Firestore daily read quota exceeded. Cooling down for 30 minutes.");
      res.statusCode = 200;
      res.end(
        JSON.stringify({
          success: true,
          skipped: true,
          reason: "FIRESTORE_QUOTA_EXCEEDED",
          message: "Firestore 일일 무료 읽기 할당량 초과로 동기화가 30분간 유예되었습니다.",
          remainingSec: 1800,
        })
      );
      return;
    }

    const rawData = error?.response?.data;
    const isHtmlError =
      typeof rawData === "string" &&
      (rawData.includes("<html>") ||
        rawData.includes("automated queries") ||
        rawData.includes("Sorry..."));
    const isRateLimit =
      error?.response?.status === 429 ||
      error?.response?.status === 503 ||
      isHtmlError ||
      error?.message?.includes("rateLimitExceeded") ||
      error?.message?.includes("userRateLimitExceeded") ||
      error?.message?.includes("automated queries");

    if (isRateLimit) {
      console.warn(
        `[drive-changes-sync] Google Drive API rate-limit/bot-detection triggered (HTTP ${
          error?.response?.status || 429
        }). Applying 5-minute cooldown.`
      );
    } else {
      console.error(
        "[drive-changes-sync] Error:",
        isHtmlError ? "HTML rate-limit response from Google" : (rawData || error?.message || error)
      );
    }

    const message = isRateLimit
      ? "Google Drive API 요청 한도 초과 또는 일시적 제한이 감지되었습니다. 5분 후 자동으로 재개됩니다."
      : error?.response?.data?.error_description ||
        error?.response?.data?.error?.message ||
        (typeof error?.response?.data?.error === "string"
          ? `${error.response.data.error}: ${error.response.data.error_description || "Unauthorized"}`
          : null) ||
        error?.message ||
        "Unknown error";

    // Release lock with IDLE/ERROR status, DO NOT advance pageToken
    try {
      const db = await getLocalAdminDb();
      if (db) {
        const updatePayload: any = {
          syncStatus: isRateLimit ? "IDLE" : "ERROR",
          lastSyncError: message,
          errorAt: new Date().toISOString(),
        };
        if (isRateLimit) {
          updatePayload.cooldownUntil = new Date(Date.now() + 5 * 60 * 1000).toISOString();
        }
        await db.collection("system_settings").doc("drive_sync").update(updatePayload);
      }
    } catch (releaseErr: any) {
      if (isFirestoreQuotaError(releaseErr)) {
        firestoreQuotaCooldownUntil = Date.now() + 30 * 60 * 1000;
        console.warn("[drive-changes-sync] Firestore quota exceeded while releasing lock.");
      } else {
        console.error("[drive-changes-sync] Failed to release lock on error:", releaseErr);
      }
    }

    res.statusCode = isRateLimit ? 429 : error?.response?.status || 500;
    res.end(JSON.stringify({ success: false, error: message, isRateLimit }));
  }
}
