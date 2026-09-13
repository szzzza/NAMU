import type { IncomingMessage, ServerResponse } from "http";
import path from "path";
import fs from "fs";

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
  const repName = eng || kor || contact || "구직자";

  if (cleanMgmtNo) {
    return `${cleanMgmtNo}_${repName}`;
  }
  return repName;
}

let cachedAdminDb: any = null;

async function getLocalAdminDb() {
  if (cachedAdminDb) return cachedAdminDb;
  try {
    const adminApp = await import("firebase-admin/app");
    const adminFirestore = await import("firebase-admin/firestore");

    let app: any = null;
    if (adminApp.getApps().length) {
      app = adminApp.getApps()[0];
    } else {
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

      if (saKeyEnv) {
        const serviceAccount = JSON.parse(saKeyEnv.trim());
        app = adminApp.initializeApp({
          credential: adminApp.cert(serviceAccount),
          projectId: backendProjectId || serviceAccount.project_id,
        });
      } else if (saPath && fs.existsSync(saPath)) {
        const serviceAccount = JSON.parse(fs.readFileSync(saPath, "utf8"));
        app = adminApp.initializeApp({
          credential: adminApp.cert(serviceAccount),
          projectId: backendProjectId || serviceAccount.project_id,
        });
      } else if (fs.existsSync(localSaPath)) {
        const serviceAccount = JSON.parse(fs.readFileSync(localSaPath, "utf8"));
        app = adminApp.initializeApp({
          credential: adminApp.cert(serviceAccount),
          projectId: backendProjectId || serviceAccount.project_id,
        });
      } else if (backendProjectId) {
        app = adminApp.initializeApp({
          projectId: backendProjectId,
          storageBucket: config?.storageBucket,
        });
      } else {
        app = adminApp.initializeApp();
      }
    }

    if (!app) return null;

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
    console.warn("[ensure-folder] Firebase Admin init skipped or failed:", err);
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
 * Checks if a Google Drive folder ID exists, is not trashed, and is accessible.
 * Returns true if valid, false if 404 / trashed / not found.
 */
async function checkDriveFolderExists(drive: any, folderId?: string | null): Promise<boolean> {
  if (!folderId || typeof folderId !== "string" || folderId === "default" || folderId.trim() === "") {
    return false;
  }
  try {
    const res = await drive.files.get({
      fileId: folderId.trim(),
      fields: "id, trashed",
      supportsAllDrives: true,
    });
    return res.data && !res.data.trashed;
  } catch (err: any) {
    const status = err?.code || err?.status || err?.response?.status;
    if (status === 404 || status === 400 || err?.message?.includes("File not found")) {
      return false;
    }
    console.warn(`[ensure-folder] Warning checking folderId ${folderId}:`, err?.message || err);
    return false;
  }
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
      db = await getLocalAdminDb();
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

    // Check if the existing driveFolderId is actually still present in Google Drive
    if (customerFolder) {
      const isValid = await checkDriveFolderExists(drive, customerFolder);
      if (!isValid) {
        console.warn(`[ensure-folder] Customer driveFolderId ${customerFolder} is stale or 404. Resetting...`);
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
      }
    }

    if (!customerFolder) {
      const searchRes = await drive.files.list({
        q: `mimeType='application/vnd.google-apps.folder' and name='${customerFolderName.replace(/'/g, "\\'")}' and '${customerDocsFolder}' in parents and trashed=false`,
        fields: "files(id, webViewLink)",
        includeItemsFromAllDrives: true,
        supportsAllDrives: true,
        corpora: "allDrives",
      });

      let customerWebViewLink: string | null = null;
      if (searchRes.data.files && searchRes.data.files.length > 0) {
        customerFolder = searchRes.data.files[0].id!;
        customerWebViewLink = searchRes.data.files[0].webViewLink || `https://drive.google.com/drive/folders/${customerFolder}`;
      } else {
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
      // 문서가 없으면 빈 고객 문서를 신규 생성하지 않고 Drive 폴더 결과만 반환.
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
