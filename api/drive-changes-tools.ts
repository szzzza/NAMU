import type { IncomingMessage, ServerResponse } from "http";
import { getAdminDb } from "../server/firebaseAdmin.js";
import {
  verifyStaffRequest,
  verifyCronOrStaffRequest,
  requireStaffRole,
  sendStaffAuthError,
} from "../server/auth/verifyStaffRequest.js";

const cleanEnv = (val?: string) =>
  val?.trim().replace(/^"|"$/g, "").replace(/^'|'$/g, "");

let firestoreQuotaCooldownUntil = 0;

function isFirestoreQuotaError(err: any): boolean {
  const code = err?.code;
  const msg = String(err?.message || "").toLowerCase();
  return (
    code === 8 ||
    code === "resource-exhausted" ||
    code === "RESOURCE_EXHAUSTED" ||
    msg.includes("quota exceeded") ||
    msg.includes("resource_exhausted")
  );
}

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

export interface ProcessedChangeResult {
  managed: boolean;
  fileId?: string | null;
  fileName?: string | null;
  parentFolderId?: string | null;
  fileScope?: "CUSTOMER" | "JOB_SEEKER" | "TASK" | null;
  scopeKey?: string | null;
  customerId?: string | null;
  jobSeekerId?: string | null;
  taskId?: string | null;
  managementNo?: string | null;
  removed?: boolean;
  trashed?: boolean;
  isActualMoveCandidate?: boolean;
  recordedFolderId?: string | null;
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

async function parseJsonBody(req: IncomingMessage): Promise<any> {
  const customReq = req as any;
  if (customReq.body && typeof customReq.body === "object") return customReq.body;
  if (typeof customReq.body === "string" && customReq.body.trim()) {
    try {
      return JSON.parse(customReq.body);
    } catch {
      return {};
    }
  }
  return new Promise((resolve) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
    });
    req.on("end", () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve({});
      }
    });
    req.on("error", () => resolve({}));
  });
}

async function handleDriveChangesSync(req: IncomingMessage, res: ServerResponse) {
  // Require valid timing-safe CRON_SECRET (for automated triggers) OR verified staff Firebase ID token.
  // Fails closed if neither is valid.
  const authResult = await verifyCronOrStaffRequest(req);
  if (!authResult.ok) {
    sendStaffAuthError(res, authResult);
    return;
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
      db = getAdminDb();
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
    seekerSnap.forEach((doc: any) => {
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
    custSnap.forEach((doc: any) => {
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
    taskSnap.forEach((doc: any) => {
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

    // Build Existing task_files Map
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
    taskFilesSnap.forEach((doc: any) => {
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
        if (err?.response?.status === 429 || err?.response?.status === 403) {
          throw err;
        }
      }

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

        // Sub-case A2: Folder Move Detection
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

    // 5. Update pageToken and release lock ONLY IF processing succeeded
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
      const db = getAdminDb();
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

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");

  if (req.method !== "GET" && req.method !== "POST") {
    res.statusCode = 405;
    res.end(JSON.stringify({ error: "Method not allowed. Use GET or POST." }));
    return;
  }

  const rawUrl = (req as any).originalUrl || req.url || "/";
  const urlObj = new URL(req.url || "/", "http://localhost");
  const queryAction = urlObj.searchParams.get("action");
  const body = req.method === "POST" ? await parseJsonBody(req) : {};

  const action = (
    body.action ||
    queryAction ||
    (rawUrl.includes("drive-changes-sync") ? "SYNC" : "") ||
    (rawUrl.includes("start-token") ? "START_TOKEN" : "") ||
    (rawUrl.includes("preview") ? "PREVIEW" : "")
  ).toUpperCase();

  // --- Action: SYNC (/api/drive-changes-sync) ---
  // Uses timing-safe CRON_SECRET or verified approved staff token (same as former api/drive-changes-sync.ts)
  if (action === "SYNC") {
    await handleDriveChangesSync(req, res);
    return;
  }

  // --- Admin-only actions: START_TOKEN, PREVIEW ---
  const authResult = await verifyStaffRequest(req);
  if (!authResult.ok) {
    sendStaffAuthError(res, authResult);
    return;
  }
  if (!requireStaffRole(res, authResult, ["admin"])) {
    return;
  }

  try {
    if (action !== "START_TOKEN" && action !== "PREVIEW") {
      res.statusCode = 400;
      res.end(
        JSON.stringify({
          error: "Invalid action. Supported actions: 'START_TOKEN', 'PREVIEW', 'SYNC'.",
        })
      );
      return;
    }

    const db = getAdminDb();
    if (!db) {
      res.statusCode = 500;
      res.end(JSON.stringify({ error: "Firebase Admin Database is not initialized." }));
      return;
    }

    // --- Action: START_TOKEN ---
    if (action === "START_TOKEN") {
      const docRef = db.collection("system_settings").doc("drive_sync");
      const docSnap = await docRef.get();

      if (docSnap.exists) {
        const existingData = docSnap.data() || {};
        if (existingData.pageToken) {
          res.statusCode = 200;
          res.end(
            JSON.stringify({
              success: true,
              reused: true,
              pageToken: existingData.pageToken,
              initializedAt: existingData.initializedAt,
              lastSyncAt: existingData.lastSyncAt,
              syncStatus: existingData.syncStatus || "READY",
            })
          );
          return;
        }
      }

      const { google } = await import("googleapis");
      const client = getOAuth2Client(google);
      const drive = google.drive({ version: "v3", auth: client });

      const response = await drive.changes.getStartPageToken({
        supportsAllDrives: true,
      });

      const pageToken = response.data.startPageToken;
      if (!pageToken) {
        res.statusCode = 500;
        res.end(
          JSON.stringify({ error: "Failed to retrieve startPageToken from Google Drive API." })
        );
        return;
      }

      const now = new Date().toISOString();
      const syncData = {
        pageToken,
        initializedAt: now,
        lastSyncAt: now,
        syncStatus: "READY",
      };

      await docRef.set(syncData, { merge: true });

      res.statusCode = 200;
      res.end(
        JSON.stringify({
          success: true,
          reused: false,
          pageToken,
          initializedAt: now,
          lastSyncAt: now,
          syncStatus: "READY",
        })
      );
      return;
    }

    // --- Action: PREVIEW ---
    const docRef = db.collection("system_settings").doc("drive_sync");
    const docSnap = await docRef.get();

    if (!docSnap.exists || !docSnap.data()?.pageToken) {
      res.statusCode = 400;
      res.end(
        JSON.stringify({
          error:
            "pageToken is not initialized in system_settings/drive_sync. Run START_TOKEN first.",
        })
      );
      return;
    }

    const usedPageToken = docSnap.data()!.pageToken as string;

    // 1. Build Managed Folders Map from Firestore
    const managedFolderMap = new Map<string, ManagedFolderInfo>();

    const seekerByManagementNo = new Map<
      string,
      { id: string; customerId?: string; taskId?: string; managementNo?: string }
    >();
    const seekerByTaskId = new Map<
      string,
      { id: string; customerId?: string; taskId?: string; managementNo?: string }
    >();
    const seekerByCustomerId = new Map<
      string,
      Array<{ id: string; customerId?: string; taskId?: string; managementNo?: string }>
    >();

    // Foreign Job Seekers
    const seekerSnap = await db.collection("foreign_job_seekers").get();
    seekerSnap.forEach((doc: any) => {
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
    custSnap.forEach((doc: any) => {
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
    taskSnap.forEach((doc: any) => {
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

    // 2. Build Existing Files Map from task_files & customer_documents
    const existingFilesMap = new Map<
      string,
      { driveFolderId?: string; fileScope?: "CUSTOMER" | "JOB_SEEKER" | "TASK" }
    >();

    const taskFilesSnap = await db.collection("task_files").get();
    taskFilesSnap.forEach((doc: any) => {
      const data = doc.data();
      const driveFileId = data.driveFileId || doc.id;
      if (driveFileId) {
        existingFilesMap.set(driveFileId, {
          driveFolderId: data.driveFolderId || undefined,
          fileScope: (data.fileScope as "CUSTOMER" | "JOB_SEEKER" | "TASK") || undefined,
        });
      }
    });

    const custDocsSnap = await db.collection("customer_documents").get();
    custDocsSnap.forEach((doc: any) => {
      const data = doc.data();
      const driveFileId = data.driveFileId || data.fileId || doc.id;
      if (driveFileId && !existingFilesMap.has(driveFileId)) {
        existingFilesMap.set(driveFileId, {
          driveFolderId: data.driveFolderId || undefined,
          fileScope: "CUSTOMER",
        });
      }
    });

    // Google Drive Client
    const { google } = await import("googleapis");
    const client = getOAuth2Client(google);
    const drive = google.drive({ version: "v3", auth: client });

    // Cache for unmanaged folder IDs to avoid redundant recursive drive.files.get calls
    const unmanagedFolderIds = new Set<string>();

    // Helper: resolve folder management status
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
        if (err?.response?.status === 429 || err?.response?.status === 403) {
          throw err;
        }
      }

      unmanagedFolderIds.add(folderId);
      return null;
    };

    // 3. Query Drive Changes API
    let currentToken: string | undefined = usedPageToken;
    let newStartPageToken: string | null = null;
    let nextPageToken: string | null = null;

    const rawChanges: DriveChangeItem[] = [];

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

    // 4. Process & Filter Changes
    const processedResults: ProcessedChangeResult[] = [];

    for (const item of rawChanges) {
      const fileId = item.fileId || item.file?.id || null;
      const fileName = item.file?.name || null;
      const parentFolderId = item.file?.parents?.[0] || null;
      const removed = item.removed ?? false;
      const trashed = item.file?.trashed ?? false;

      let managedInfo: ManagedFolderInfo | null = null;
      if (parentFolderId) {
        managedInfo = await resolveManagedFolder(parentFolderId);
      }

      const existingRecord = fileId ? existingFilesMap.get(fileId) : undefined;
      const recordedFolderId = existingRecord?.driveFolderId || null;

      const isActualMoveCandidate =
        !removed &&
        !trashed &&
        !!fileId &&
        !!existingRecord &&
        !!recordedFolderId &&
        recordedFolderId !== parentFolderId;

      if (managedInfo) {
        processedResults.push({
          managed: true,
          fileId,
          fileName,
          parentFolderId,
          fileScope: managedInfo.fileScope,
          scopeKey: managedInfo.scopeKey,
          customerId: managedInfo.customerId || null,
          jobSeekerId: managedInfo.jobSeekerId || null,
          taskId: managedInfo.taskId || null,
          managementNo: managedInfo.managementNo || null,
          removed,
          trashed,
          isActualMoveCandidate,
          recordedFolderId,
        });
      } else {
        processedResults.push({
          managed: false,
          fileId,
          fileName,
          parentFolderId,
          fileScope: existingRecord?.fileScope || null,
          scopeKey: null,
          customerId: null,
          jobSeekerId: null,
          taskId: null,
          managementNo: null,
          removed,
          trashed,
          isActualMoveCandidate,
          recordedFolderId,
        });
      }
    }

    const managedChanges = processedResults.filter((r) => r.managed);
    const unmanagedChanges = processedResults.filter((r) => !r.managed);

    const customerCount = managedChanges.filter((r) => r.fileScope === "CUSTOMER").length;
    const jobSeekerCount = managedChanges.filter((r) => r.fileScope === "JOB_SEEKER").length;
    const taskCount = managedChanges.filter((r) => r.fileScope === "TASK").length;
    const actualMoveCandidates = managedChanges.filter((r) => r.isActualMoveCandidate);

    const ignoredFiles = unmanagedChanges.map((r) => ({
      fileId: r.fileId,
      fileName: r.fileName || "unknown",
      parentFolderId: r.parentFolderId,
    }));

    res.statusCode = 200;
    res.end(
      JSON.stringify({
        success: true,
        usedPageToken,
        storedTokenChanged: false, // DRY-RUN: Must be NO
        totalChangesCount: rawChanges.length,
        managedChangesCount: managedChanges.length,
        unmanagedChangesCount: unmanagedChanges.length,
        tokensReturnedFromApi: {
          nextPageToken,
          newStartPageToken,
        },
        counts: {
          CUSTOMER: customerCount,
          JOB_SEEKER: jobSeekerCount,
          TASK: taskCount,
          ACTUAL_MOVE_CANDIDATE: actualMoveCandidates.length,
        },
        managedChanges,
        ignoredFiles,
      })
    );
  } catch (error: any) {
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
        `[drive-changes-tools] Google Drive API rate-limit/bot-detection triggered (HTTP ${
          error?.response?.status || 429
        }).`
      );
    } else {
      console.error(
        "[drive-changes-tools] Error:",
        isHtmlError ? "HTML rate-limit response from Google" : (rawData || error?.message || error)
      );
    }

    const message = isRateLimit
      ? "Google Drive API 요청 한도 초과 또는 일시적 제한이 감지되었습니다. 잠시 후 다시 시도해주세요."
      : error?.response?.data?.error?.message || error?.message || "Unknown error";
    res.statusCode = isRateLimit ? 429 : error?.response?.status || 500;
    res.end(JSON.stringify({ error: message, isRateLimit }));
  }
}
