import { type StaffAuthSuccess } from "../auth/verifyStaffRequest.js";
import {
  canServer,
  getServerMenuScope,
  type ServerPermissionContext,
} from "../auth/permissionEvaluator.js";

export interface MaintenanceResult {
  status: number;
  payload: Record<string, any>;
}

const cleanEnv = (val?: string) =>
  val?.trim().replace(/^"|"$/g, "").replace(/^'|'$/g, "");

function isSafeDocId(id: unknown): id is string {
  return (
    typeof id === "string" &&
    id.trim().length > 0 &&
    id.trim().length <= 200 &&
    !id.includes("/")
  );
}

function isProtectedDriveId(
  folderId: string | null | undefined,
  folderName?: string
): boolean {
  if (!folderId || typeof folderId !== "string") return true;
  const lowerId = folderId.toLowerCase().trim();
  const lowerName = folderName ? folderName.toLowerCase().trim() : "";

  if (lowerName === "namu_uploads" || lowerName === "고객문서") {
    return true;
  }

  const protectedIds = ["namu_uploads", "root", "mydrive", "appdata"];
  if (protectedIds.includes(lowerId)) {
    return true;
  }
  return false;
}

async function createDriveClient(): Promise<any | null> {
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

  const { google } = await import("googleapis");
  const client = new google.auth.OAuth2(
    adminClientId,
    adminClientSecret,
    cleanEnv(process.env.APP_URL) || "https://developers.google.com/oauthplayground"
  );
  client.setCredentials({ refresh_token: adminRefreshToken });
  return google.drive({ version: "v3", auth: client });
}

export async function executeTaskHardDelete(params: {
  body: Record<string, any>;
  authResult: StaffAuthSuccess;
  ctx: ServerPermissionContext;
  db: any;
}): Promise<MaintenanceResult> {
  const { body, authResult, ctx, db } = params;

  if (!canServer(ctx, "task-list", "delete")) {
    return {
      status: 403,
      payload: {
        success: false,
        code: "FORBIDDEN",
        error: "업무 삭제 권한이 없습니다.",
      },
    };
  }

  const taskScope = getServerMenuScope(ctx, "task-list");
  const adminUser = {
    uid: authResult.uid,
    email: authResult.email,
    role: ctx.role,
  };

  const rawTaskId = body?.taskId;
  const rawIdempotencyKey = body?.idempotencyKey;
  if (!isSafeDocId(rawTaskId)) {
    return {
      status: 400,
      payload: { error: "taskId가 필요합니다." },
    };
  }
  const taskId = rawTaskId.trim();
  const opId = isSafeDocId(rawIdempotencyKey)
    ? rawIdempotencyKey.trim()
    : `task_hard_delete_${taskId}_${Date.now()}`;

  // Check existing operation
  const existingOp = await db.collection("deletion_operations").doc(opId).get();
  if (existingOp.exists) {
    const opData = existingOp.data();
    if (opData?.status === "completed") {
      return {
        status: 200,
        payload: {
          success: true,
          status: "completed",
          message: "이미 완료된 삭제 작업입니다.",
          operation: opData,
        },
      };
    }
  }

  // Fetch task
  const taskDoc = await db.collection("tasks").doc(taskId).get();
  if (!taskDoc.exists) {
    return {
      status: 404,
      payload: { error: "업무를 찾을 수 없습니다." },
    };
  }
  const taskData = taskDoc.data() || {};

  if (taskScope === "own" && taskData?.assignedStaffId !== authResult.uid) {
    return {
      status: 403,
      payload: {
        success: false,
        code: "FORBIDDEN",
        error: "본인 담당 업무만 삭제할 수 있습니다.",
      },
    };
  }

  // Check soft-delete
  if (!taskData.isDeleted) {
    return {
      status: 400,
      payload: {
        error: "업무가 먼저 휴지통으로 이동(soft-delete)되어야 합니다.",
      },
    };
  }

  let customerDriveFolderId: string | null = null;
  if (taskData.customerId) {
    const custDoc = await db.collection("customers").doc(taskData.customerId).get();
    if (custDoc.exists) {
      customerDriveFolderId = custDoc.data()?.driveFolderId || null;
    }
  }

  const taskFilesSnap = await db
    .collection("task_files")
    .where("taskId", "==", taskId)
    .get();
  const taskFilesList = taskFilesSnap.docs.map((d: any) => ({
    id: d.id,
    ...d.data(),
  }));

  const plannedFilesToDelete: Array<{ id: string; name: string; type: string }> = [];

  for (const f of taskFilesList) {
    if (!f.driveFileId) continue;

    const otherTaskFiles = await db
      .collection("task_files")
      .where("driveFileId", "==", f.driveFileId)
      .get();
    const otherRefs = otherTaskFiles.docs.filter(
      (d: any) => d.data()?.taskId !== taskId
    );

    const custDocsRefs = await db
      .collection("customer_documents")
      .where("driveFileId", "==", f.driveFileId)
      .get();

    if (otherRefs.length === 0 && custDocsRefs.docs.length === 0) {
      plannedFilesToDelete.push({
        id: f.driveFileId,
        name: f.fileName || f.name || "Task File",
        type: "file",
      });
    } else {
      console.log(`[Task Delete] Preserved shared file ${f.driveFileId}`);
    }
  }

  if (taskData.driveFolderId) {
    const folderId = taskData.driveFolderId;
    const isRootFolder =
      folderId === "NAMU_Uploads" ||
      folderId === customerDriveFolderId ||
      isProtectedDriveId(folderId, taskData.driveFolderName);

    const refCusts = await db
      .collection("customers")
      .where("driveFolderId", "==", folderId)
      .get();
    const isCustomerRoot = refCusts.docs.length > 0;

    const refTasks = await db
      .collection("tasks")
      .where("driveFolderId", "==", folderId)
      .get();
    const isSharedFolder =
      refTasks.docs.filter((d: any) => d.id !== taskId).length > 0;

    if (!isRootFolder && !isCustomerRoot && !isSharedFolder) {
      plannedFilesToDelete.push({
        id: folderId,
        name: taskData.driveFolderName || "Task Folder",
        type: "folder",
      });
    } else {
      console.warn(`[Task Delete] Task folder ${folderId} is protected.`);
    }
  }

  // Collect linked foreign job seekers to delete along with this task card
  const jobSeekersToDelete: string[] = [];
  if (taskData.foreignJobSeekerId) {
    jobSeekersToDelete.push(taskData.foreignJobSeekerId);
  }
  if (
    taskData.jobSeekerId &&
    !jobSeekersToDelete.includes(taskData.jobSeekerId)
  ) {
    jobSeekersToDelete.push(taskData.jobSeekerId);
  }

  try {
    const seekersByTaskId = await db
      .collection("foreign_job_seekers")
      .where("taskId", "==", taskId)
      .get();
    for (const d of seekersByTaskId.docs) {
      if (!jobSeekersToDelete.includes(d.id)) {
        jobSeekersToDelete.push(d.id);
      }
    }
  } catch (fErr) {
    console.warn(
      "[Task Delete] Error querying foreign_job_seekers by taskId:",
      fErr
    );
  }

  if (taskData.managementNo) {
    try {
      const seekersByMgt = await db
        .collection("foreign_job_seekers")
        .where("managementNo", "==", taskData.managementNo)
        .get();
      for (const d of seekersByMgt.docs) {
        if (!jobSeekersToDelete.includes(d.id)) {
          jobSeekersToDelete.push(d.id);
        }
      }
    } catch (fErr) {
      console.warn(
        "[Task Delete] Error querying foreign_job_seekers by managementNo:",
        fErr
      );
    }
  }

  const operationData = {
    operationId: opId,
    operationType: "task_hard_delete",
    targetTaskId: taskId,
    status: "planned",
    plannedFilesCount: plannedFilesToDelete.length,
    completedFilesCount: 0,
    failedFilesCount: 0,
    completedFiles: [],
    failedFiles: [],
    linkedJobSeekersCount: jobSeekersToDelete.length,
    createdAt: new Date(),
    updatedAt: new Date(),
    requestedBy: adminUser.email || adminUser.uid,
  };
  await db.collection("deletion_operations").doc(opId).set(operationData);

  let drive: any = null;
  try {
    drive = await createDriveClient();
  } catch (clientErr) {
    console.warn(
      "[Task Delete] Google Drive client not configured or available:",
      clientErr
    );
  }

  await db
    .collection("deletion_operations")
    .doc(opId)
    .update({ status: "deleting_drive", updatedAt: new Date() });

  const completedFiles: string[] = [];
  const failedFiles: Array<{ id: string; error: string }> = [];

  if (drive) {
    for (const item of plannedFilesToDelete) {
      try {
        await drive.files.delete({ fileId: item.id, supportsAllDrives: true });
        completedFiles.push(item.id);
      } catch (driveErr: any) {
        if (driveErr.response?.status === 404 || driveErr.status === 404) {
          completedFiles.push(item.id);
        } else {
          console.error(
            `[Task Delete] Drive item delete failure ${item.id}:`,
            driveErr
          );
          failedFiles.push({
            id: item.id,
            error: driveErr.message || "Drive Error",
          });
        }
      }
    }
  }

  await db.collection("deletion_operations").doc(opId).update({
    status: "deleting_metadata",
    completedFilesCount: completedFiles.length,
    failedFilesCount: failedFiles.length,
    completedFiles,
    failedFiles,
    updatedAt: new Date(),
  });

  // Delete task_files
  for (const f of taskFilesList) {
    try {
      await db.collection("task_files").doc(f.id).delete();
    } catch (err: any) {
      console.error(
        `[Task Delete] Firestore task_files delete failure ${f.id}:`,
        err
      );
    }
  }

  // Delete linked foreign job seekers and their managementNo task files (leaving customer cards intact)
  for (const seekerId of jobSeekersToDelete) {
    try {
      const seekerDoc = await db
        .collection("foreign_job_seekers")
        .doc(seekerId)
        .get();
      if (seekerDoc.exists) {
        const seekerData = seekerDoc.data() || {};
        if (
          drive &&
          seekerData.driveFolderId &&
          seekerData.driveFolderId !== customerDriveFolderId &&
          !isProtectedDriveId(seekerData.driveFolderId, seekerData.driveFolderName)
        ) {
          try {
            await drive.files.delete({
              fileId: seekerData.driveFolderId,
              supportsAllDrives: true,
            });
          } catch (seErr: any) {
            console.warn(
              `[Task Delete] Failed to delete seeker drive folder ${seekerData.driveFolderId}:`,
              seErr.message
            );
          }
        }
        if (seekerData.managementNo) {
          const seekerTfSnap = await db
            .collection("task_files")
            .where("managementNo", "==", seekerData.managementNo)
            .get();
          for (const tfDoc of seekerTfSnap.docs) {
            try {
              await db.collection("task_files").doc(tfDoc.id).delete();
            } catch {
              // ignore
            }
          }
        }
        await db.collection("foreign_job_seekers").doc(seekerId).delete();
        console.log(
          `[Task Delete] Deleted linked foreign_job_seekers document: ${seekerId}`
        );
      }
    } catch (sDelErr) {
      console.error(
        `[Task Delete] Error deleting linked seeker ${seekerId}:`,
        sDelErr
      );
    }
  }

  await db
    .collection("deletion_operations")
    .doc(opId)
    .update({ status: "deleting_task", updatedAt: new Date() });
  await db.collection("tasks").doc(taskId).delete();

  const finalStatus = failedFiles.length > 0 ? "partially_failed" : "completed";
  await db.collection("deletion_operations").doc(opId).update({
    status: finalStatus,
    updatedAt: new Date(),
  });

  return {
    status: 200,
    payload: {
      success: true,
      status: finalStatus,
      message:
        finalStatus === "completed"
          ? "업무가 완전히 영구 삭제되었습니다."
          : "업무가 영구 삭제되었으나 일부 드라이브 파일 삭제가 실패했습니다.",
      completedCount: completedFiles.length,
      failedCount: failedFiles.length,
      deletedJobSeekersCount: jobSeekersToDelete.length,
      failedFiles,
    },
  };
}

export async function executeCustomerHardDelete(params: {
  body: Record<string, any>;
  authResult: StaffAuthSuccess;
  ctx: ServerPermissionContext;
  db: any;
}): Promise<MaintenanceResult> {
  const { body, authResult, ctx, db } = params;

  if (!canServer(ctx, "customer-list", "delete")) {
    return {
      status: 403,
      payload: {
        success: false,
        code: "FORBIDDEN",
        error: "고객 삭제 권한이 없습니다.",
      },
    };
  }
  if (
    getServerMenuScope(ctx, "customer-list") === "own" &&
    ctx.role !== "admin"
  ) {
    return {
      status: 403,
      payload: {
        success: false,
        code: "FORBIDDEN",
        error: "전체 범위 권한이 있는 경우에만 고객 영구 삭제가 가능합니다.",
      },
    };
  }

  const adminUser = {
    uid: authResult.uid,
    email: authResult.email,
    role: ctx.role,
  };

  const rawCustomerId = body?.customerId;
  const rawIdempotencyKey = body?.idempotencyKey;
  if (!isSafeDocId(rawCustomerId)) {
    return {
      status: 400,
      payload: { error: "customerId가 필요합니다." },
    };
  }
  const customerId = rawCustomerId.trim();
  const opId = isSafeDocId(rawIdempotencyKey)
    ? rawIdempotencyKey.trim()
    : `customer_hard_delete_${customerId}_${Date.now()}`;

  // Check existing operation
  const existingOp = await db.collection("deletion_operations").doc(opId).get();
  if (existingOp.exists) {
    const opData = existingOp.data();
    if (opData?.status === "completed") {
      return {
        status: 200,
        payload: {
          success: true,
          status: "completed",
          message: "이미 완료된 고객 삭제 작업입니다.",
          operation: opData,
        },
      };
    }
  }

  // Fetch customer
  const custDoc = await db.collection("customers").doc(customerId).get();
  if (!custDoc.exists) {
    return {
      status: 404,
      payload: { error: "고객을 찾을 수 없습니다." },
    };
  }
  const custData = custDoc.data() || {};

  // Check related tasks (must be zero)
  const relatedTasksSnap = await db
    .collection("tasks")
    .where("customerId", "==", customerId)
    .get();
  if (relatedTasksSnap.docs.length > 0) {
    return {
      status: 400,
      payload: {
        error: `이 고객은 연결된 업무가 ${relatedTasksSnap.docs.length}개 남아 있어 삭제할 수 없습니다. 모든 업무를 먼저 영구 삭제해야 합니다.`,
      },
    };
  }

  const custDocsSnap = await db
    .collection("customer_documents")
    .where("customerId", "==", customerId)
    .get();
  const custDocsList = custDocsSnap.docs.map((d: any) => ({
    id: d.id,
    ...d.data(),
  }));

  const plannedFilesToDelete: Array<{ id: string; name: string; type: string }> = [];

  for (const doc of custDocsList) {
    if (doc.driveFileId) {
      plannedFilesToDelete.push({
        id: doc.driveFileId,
        name: doc.fileName || doc.name || "Customer Document",
        type: "file",
      });
    }
  }

  const rootFolderId = custData.driveFolderId;
  if (rootFolderId) {
    const isRootFolder =
      rootFolderId === "NAMU_Uploads" ||
      rootFolderId === "고객문서" ||
      isProtectedDriveId(rootFolderId, custData.driveFolderName);

    const refCusts = await db
      .collection("customers")
      .where("driveFolderId", "==", rootFolderId)
      .get();
    const isSharedFolder =
      refCusts.docs.filter((d: any) => d.id !== customerId).length > 0;

    if (!isRootFolder && !isSharedFolder) {
      plannedFilesToDelete.push({
        id: rootFolderId,
        name: custData.driveFolderName || "Customer Root Folder",
        type: "folder",
      });
    } else {
      console.warn(
        `[Customer Delete] Customer root folder ${rootFolderId} is protected.`
      );
    }
  }

  const operationData = {
    operationId: opId,
    operationType: "customer_hard_delete",
    targetCustomerId: customerId,
    status: "planned",
    plannedFilesCount: plannedFilesToDelete.length,
    completedFilesCount: 0,
    failedFilesCount: 0,
    completedFiles: [],
    failedFiles: [],
    createdAt: new Date(),
    updatedAt: new Date(),
    requestedBy: adminUser.email || adminUser.uid,
  };
  await db.collection("deletion_operations").doc(opId).set(operationData);

  let drive: any = null;
  try {
    drive = await createDriveClient();
  } catch (clientErr) {
    console.warn(
      "[Customer Delete] Google Drive client not configured or available:",
      clientErr
    );
  }

  await db
    .collection("deletion_operations")
    .doc(opId)
    .update({ status: "deleting_drive", updatedAt: new Date() });

  const completedFiles: string[] = [];
  const failedFiles: Array<{ id: string; error: string }> = [];

  if (drive) {
    for (const item of plannedFilesToDelete) {
      try {
        await drive.files.delete({ fileId: item.id, supportsAllDrives: true });
        completedFiles.push(item.id);
      } catch (driveErr: any) {
        if (driveErr.response?.status === 404 || driveErr.status === 404) {
          completedFiles.push(item.id);
        } else {
          console.error(
            `[Customer Delete] Drive item delete failure ${item.id}:`,
            driveErr
          );
          failedFiles.push({
            id: item.id,
            error: driveErr.message || "Drive Error",
          });
        }
      }
    }
  } else if (plannedFilesToDelete.length > 0) {
    for (const item of plannedFilesToDelete) {
      failedFiles.push({
        id: item.id,
        error: "Google Drive credentials are not configured.",
      });
    }
  }

  await db.collection("deletion_operations").doc(opId).update({
    status: "deleting_metadata",
    completedFilesCount: completedFiles.length,
    failedFilesCount: failedFiles.length,
    completedFiles,
    failedFiles,
    updatedAt: new Date(),
  });

  for (const doc of custDocsList) {
    try {
      await db.collection("customer_documents").doc(doc.id).delete();
    } catch (err: any) {
      console.error(
        `[Customer Delete] Firestore customer_documents delete failure ${doc.id}:`,
        err
      );
    }
  }

  await db
    .collection("deletion_operations")
    .doc(opId)
    .update({ status: "deleting_customer", updatedAt: new Date() });
  await db.collection("customers").doc(customerId).delete();

  const finalStatus = failedFiles.length > 0 ? "partially_failed" : "completed";
  await db.collection("deletion_operations").doc(opId).update({
    status: finalStatus,
    updatedAt: new Date(),
  });

  return {
    status: 200,
    payload: {
      success: true,
      status: finalStatus,
      message:
        finalStatus === "completed"
          ? "고객 정보가 완전히 영구 삭제되었습니다."
          : "고객 정보가 영구 삭제되었으나 일부 드라이브 파일 삭제가 실패했습니다.",
      completedCount: completedFiles.length,
      failedCount: failedFiles.length,
      failedFiles,
    },
  };
}

export async function executeAdminClearTestData(params: {
  authResult: StaffAuthSuccess;
  db: any;
}): Promise<MaintenanceResult> {
  const { authResult, db } = params;

  const normalizedRole = (authResult.role || "").trim().toLowerCase();
  if (normalizedRole !== "admin") {
    return {
      status: 403,
      payload: {
        success: false,
        code: "FORBIDDEN",
        error: "관리자 권한이 필요합니다",
        message: "관리자 권한이 필요합니다",
      },
    };
  }

  const collectionsToClear = [
    "tasks",
    "customers",
    "foreign_job_seekers",
    "customer_documents",
    "notifications",
    "sns_posts",
    "announcements",
    "consultation_logs",
    "task_processing_logs",
    "guide_posts",
    "task_transfer_requests",
    "task_files",
    "counters",
    "deletion_operations",
  ];

  const deletedCounts: Record<string, number> = {};

  for (const colName of collectionsToClear) {
    try {
      const colRef = db.collection(colName);
      const snap = await colRef.get();
      let count = 0;
      if (snap.size > 0) {
        const docs = snap.docs;
        for (let i = 0; i < docs.length; i += 400) {
          const batch = db.batch();
          const chunk = docs.slice(i, i + 400);
          for (const doc of chunk) {
            batch.delete(doc.ref);
          }
          await batch.commit();
          count += chunk.length;
        }
      }
      deletedCounts[colName] = count;
    } catch (colErr: any) {
      console.error(
        `[Clear Data] Error clearing collection ${colName}:`,
        colErr
      );
      deletedCounts[colName] = -1;
    }
  }

  console.log(
    `[Clear Data] Successfully wiped collections by admin (${authResult.email}):`,
    deletedCounts
  );

  return {
    status: 200,
    payload: {
      success: true,
      message: "모든 테스트 데이터가 안전하게 초기화되었습니다.",
      deletedCounts,
    },
  };
}
