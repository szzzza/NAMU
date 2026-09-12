import type { IncomingMessage, ServerResponse } from "http";
import { getAdminDb } from "../server/firebaseAdmin.ts";
import { buildCustomerFolderName, buildJobSeekerFolderName } from "../server/driveFolderNameUtils.ts";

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

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  if (req.method !== "POST") {
    res.statusCode = 405;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ error: "Method not allowed. Use POST." }));
    return;
  }

  try {
    const body = await parseBody(req);
    const { customerId, userEmail, managementNo, category, userName, taskFolder } = body;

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

    const folderType =
      body.type ||
      (body.taskId || (body.serialNumber && !body.managementNo) || req.url?.includes("ensure-task-folder")
        ? "TASK"
        : body.managementNo
        ? "JOB_SEEKER"
        : "CUSTOMER");

    if (!customerId) {
      res.statusCode = 400;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ error: "Missing customerId" }));
      return;
    }

    const { google } = await import("googleapis");
    const client = getOAuth2Client(google);
    const drive = google.drive({ version: "v3", auth: client });

    let db: any = null;
    try {
      db = getAdminDb();
    } catch (e) {
      console.warn("[ensure-folder] Firebase Admin not initialized:", e);
    }

    // 1. Ensure root and "고객문서" folders
    const rootFolder = await getFolderId(drive, null, "NAMU_Uploads", userEmail);
    const customerDocsFolder = await getFolderId(drive, rootFolder, "고객문서", userEmail);

    // 2. Fetch customer from Firestore if exists
    let existingDriveFolderId: string | null = null;
    let customerDocExists = false;
    let cData: any = {};
    if (db) {
      try {
        const docRef = db.collection("customers").doc(customerId);
        const docSnap = await docRef.get();
        if (docSnap.exists) {
          customerDocExists = true;
          cData = docSnap.data() || {};
          existingDriveFolderId = cData.driveFolderId || null;
        }
      } catch (dbErr) {
        console.error("[ensure-folder] Failed to fetch customer from Firestore:", dbErr);
      }
    }

    const mergedData = {
      ...cData,
      ...body,
    };

    const customerFolderName = buildCustomerFolderName(mergedData);
    let customerFolder = existingDriveFolderId;

    if (!customerFolder) {
      const searchRes = await drive.files.list({
        q: `mimeType='application/vnd.google-apps.folder' and name='${customerFolderName.replace(/'/g, "\\'")}' and '${customerDocsFolder}' in parents and trashed=false`,
        fields: "files(id)",
        includeItemsFromAllDrives: true,
        supportsAllDrives: true,
        corpora: "allDrives",
      });

      if (searchRes.data.files && searchRes.data.files.length > 0) {
        customerFolder = searchRes.data.files[0].id!;
      } else {
        const folder = await drive.files.create({
          requestBody: {
            name: customerFolderName,
            mimeType: "application/vnd.google-apps.folder",
            parents: [customerDocsFolder],
          },
          fields: "id",
        });
        customerFolder = folder.data.id!;
      }

      // customers 문서가 실제로 Firestore에 존재하는 경우에만 driveFolderId를 update.
      // 문서가 없으면 빈 고객 문서를 신규 생성하지 않고 Drive 폴더 결과만 반환.
      if (db && customerFolder && customerDocExists) {
        try {
          await db.collection("customers").doc(customerId).update({
            driveFolderId: customerFolder,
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
        q: `mimeType='application/vnd.google-apps.folder' and name='${jobseekerFolderName.replace(/'/g, "\\'")}' and '${customerFolder}' in parents and trashed=false`,
        fields: "files(id, name, webViewLink)",
        includeItemsFromAllDrives: true,
        supportsAllDrives: true,
        corpora: "allDrives",
      });

      if (searchJobseekerRes.data.files && searchJobseekerRes.data.files.length > 0) {
        jobseekerFolderId = searchJobseekerRes.data.files[0].id!;
        jobseekerWebViewLink =
          searchJobseekerRes.data.files[0].webViewLink ||
          `https://drive.google.com/drive/folders/${jobseekerFolderId}`;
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
        .replace(/[\/\\?*:<>|]/g, "_")
        .replace(/\s+/g, " ")
        .trim();

      let taskFolderId: string | null = null;
      let taskFolderWebViewLink: string | null = null;

      const searchTaskFolderRes = await drive.files.list({
        q: `mimeType='application/vnd.google-apps.folder' and name='${cleanFolderName.replace(/'/g, "\\'")}' and '${customerFolder}' in parents and trashed=false`,
        fields: "files(id, name, webViewLink)",
        includeItemsFromAllDrives: true,
        supportsAllDrives: true,
        corpora: "allDrives",
      });

      if (searchTaskFolderRes.data.files && searchTaskFolderRes.data.files.length > 0) {
        taskFolderId = searchTaskFolderRes.data.files[0].id!;
        taskFolderWebViewLink =
          searchTaskFolderRes.data.files[0].webViewLink ||
          `https://drive.google.com/drive/folders/${taskFolderId}`;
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
    const passportFolder = await getFolderId(drive, customerFolder, "여권", userEmail);
    const arcFolder = await getFolderId(drive, customerFolder, "외국인등록증", userEmail);
    const commonFolder = await getFolderId(drive, customerFolder, "공통서류", userEmail);
    const etcFolder = await getFolderId(drive, customerFolder, "기타", userEmail);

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
          passport: passportFolder,
          alien_registration_card: arcFolder,
          common: commonFolder,
          etc: etcFolder,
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
