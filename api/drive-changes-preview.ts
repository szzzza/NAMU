import type { IncomingMessage, ServerResponse } from "http";
import { getAdminDb } from "../server/firebaseAdmin.ts";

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

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");

  if (req.method !== "GET" && req.method !== "POST") {
    res.statusCode = 405;
    res.end(JSON.stringify({ error: "Method not allowed. Use GET or POST." }));
    return;
  }

  try {
    const db = getAdminDb();
    if (!db) {
      res.statusCode = 500;
      res.end(JSON.stringify({ error: "Firebase Admin Database is not initialized." }));
      return;
    }

    const docRef = db.collection("system_settings").doc("drive_sync");
    const docSnap = await docRef.get();

    if (!docSnap.exists || !docSnap.data()?.pageToken) {
      res.statusCode = 400;
      res.end(
        JSON.stringify({
          error: "pageToken is not initialized in system_settings/drive_sync. Run /api/drive-changes-start-token first.",
        })
      );
      return;
    }

    const usedPageToken = docSnap.data()!.pageToken as string;

    // 1. Build Managed Folders Map from Firestore
    const managedFolderMap = new Map<string, ManagedFolderInfo>();

    // Auxiliary lookup maps for linking job seekers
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

    // 2. Build Existing Files Map from task_files & customer_documents
    const existingFilesMap = new Map<
      string,
      { driveFolderId?: string; fileScope?: "CUSTOMER" | "JOB_SEEKER" | "TASK" }
    >();

    const taskFilesSnap = await db.collection("task_files").get();
    taskFilesSnap.forEach((doc) => {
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
    custDocsSnap.forEach((doc) => {
      const data = doc.data();
      const driveFileId = data.driveFileId || data.fileId || doc.id;
      if (driveFileId && !existingFilesMap.has(driveFileId)) {
        existingFilesMap.set(driveFileId, {
          driveFolderId: data.driveFolderId || undefined,
          fileScope: "CUSTOMER",
        });
      }
    });

    // Google Drive Client (Loaded dynamically to reduce Vercel trace & cold-start overhead)
    const { google } = await import("googleapis");
    const client = getOAuth2Client(google);
    const drive = google.drive({ version: "v3", auth: client });

    // Helper: resolve folder management status (handles subfolders like 여권, 외국인등록증, etc.)
    const resolveManagedFolder = async (folderId: string): Promise<ManagedFolderInfo | null> => {
      if (!folderId) return null;
      if (managedFolderMap.has(folderId)) {
        return managedFolderMap.get(folderId)!;
      }

      // Query Drive for the folder's parent
      try {
        const folderRes = await drive.files.get({
          fileId: folderId,
          fields: "id, name, parents",
          supportsAllDrives: true,
        });
        const parents = folderRes.data.parents;
        if (parents && parents.length > 0) {
          const parentId = parents[0];
          // Check if parent is a managed folder (e.g. customer folder)
          const parentManaged = managedFolderMap.has(parentId)
            ? managedFolderMap.get(parentId)!
            : await resolveManagedFolder(parentId);

          if (parentManaged) {
            // Inheritance: subfolder inherits scope and keys
            const subfolderInfo: ManagedFolderInfo = { ...parentManaged };
            managedFolderMap.set(folderId, subfolderInfo);
            return subfolderInfo;
          }
        }
      } catch (err) {
        // Folder deleted or inaccessible
      }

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

      // ACTUAL MOVE condition: File already existed in DB AND its recorded folderId != current parentFolderId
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
    console.error("[drive-changes-preview] Error:", error?.response?.data || error?.message || error);
    const message = error?.response?.data?.error?.message || error?.message || "Unknown error";
    res.statusCode = error?.response?.status || 500;
    res.end(JSON.stringify({ error: message }));
  }
}
