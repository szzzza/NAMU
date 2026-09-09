import type { IncomingMessage, ServerResponse } from "http";
import { getAdminDb } from "../server/firebaseAdmin.ts";
import { buildCustomerFolderName, buildJobSeekerFolderName } from "../server/driveFolderNameUtils.ts";

const cleanEnv = (val?: string) =>
  val?.trim().replace(/^"|"$/g, "").replace(/^'|'$/g, "");

function getOAuth2Client(googleObj: any) {
  const adminClientId = cleanEnv(process.env.ADMIN_GOOGLE_CLIENT_ID);
  const adminClientSecret = cleanEnv(process.env.ADMIN_GOOGLE_CLIENT_SECRET);
  const adminRefreshToken = cleanEnv(process.env.ADMIN_GOOGLE_REFRESH_TOKEN);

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
      // Non-critical
    }
  }

  return folderId;
}

async function parseBody(req: IncomingMessage): Promise<any> {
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
    const { customerId, managementNo, userEmail } = body;

    if (!customerId || !managementNo) {
      res.statusCode = 400;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ error: "Missing customerId or managementNo" }));
      return;
    }

    const { google } = await import("googleapis");
    const client = getOAuth2Client(google);
    const drive = google.drive({ version: "v3", auth: client });

    let db: any = null;
    try {
      db = getAdminDb();
    } catch (e) {
      console.warn("[ensure-jobseeker-folder] Firebase Admin not initialized:", e);
    }

    // 1. Fetch customer from Firestore using customerId to get verified customer data and driveFolderId
    let customerDriveFolderId: string | null = null;
    let custData: any = {};

    if (db) {
      try {
        const custDocRef = db.collection("customers").doc(customerId);
        const custDocSnap = await custDocRef.get();
        if (custDocSnap.exists) {
          custData = custDocSnap.data() || {};
          customerDriveFolderId = custData.driveFolderId || null;
        }
      } catch (dbErr) {
        console.error("Failed to fetch customer from Firestore in ensure-jobseeker-folder:", dbErr);
      }
    }

    const mergedCustomerData = {
      ...custData,
      ...body,
    };

    // 2. Ensure customer parent folder (NAMU_Uploads/고객문서/{CustomerFolderName})
    const rootFolder = await getFolderId(drive, null, "NAMU_Uploads", userEmail);
    const customerDocsFolder = await getFolderId(drive, rootFolder, "고객문서", userEmail);

    const customerFolderName = buildCustomerFolderName(mergedCustomerData);

    // If customer document does not have driveFolderId or needs creation/lookup
    if (!customerDriveFolderId) {
      const searchCustomerFolderRes = await drive.files.list({
        q: `mimeType='application/vnd.google-apps.folder' and name='${customerFolderName.replace(/'/g, "\\'")}' and '${customerDocsFolder}' in parents and trashed=false`,
        fields: "files(id)",
        includeItemsFromAllDrives: true,
        supportsAllDrives: true,
        corpora: "allDrives",
      });

      if (searchCustomerFolderRes.data.files && searchCustomerFolderRes.data.files.length > 0) {
        customerDriveFolderId = searchCustomerFolderRes.data.files[0].id!;
      } else {
        const newCustFolder = await drive.files.create({
          requestBody: {
            name: customerFolderName,
            mimeType: "application/vnd.google-apps.folder",
            parents: [customerDocsFolder],
          },
          fields: "id",
        });
        customerDriveFolderId = newCustFolder.data.id!;
      }

      if (db && customerDriveFolderId) {
        try {
          await db.collection("customers").doc(customerId).set(
            { driveFolderId: customerDriveFolderId },
            { merge: true }
          );
        } catch (dbErr) {
          console.error("Failed to update customer driveFolderId:", dbErr);
        }
      }
    }

    // 3. Ensure Job Seeker Folder: "{관리번호}_{대표성명}" (e.g. "260715-101_KHATRI PREM BAHADUR")
    const jobseekerFolderName = buildJobSeekerFolderName(managementNo, mergedCustomerData);
    let jobseekerFolderId: string | null = null;
    let jobseekerWebViewLink: string | null = null;

    const searchJobseekerRes = await drive.files.list({
      q: `mimeType='application/vnd.google-apps.folder' and name='${jobseekerFolderName.replace(/'/g, "\\'")}' and '${customerDriveFolderId}' in parents and trashed=false`,
      fields: "files(id, name, webViewLink)",
      includeItemsFromAllDrives: true,
      supportsAllDrives: true,
      corpora: "allDrives",
    });

    if (searchJobseekerRes.data.files && searchJobseekerRes.data.files.length > 0) {
      jobseekerFolderId = searchJobseekerRes.data.files[0].id!;
      jobseekerWebViewLink = searchJobseekerRes.data.files[0].webViewLink || `https://drive.google.com/drive/folders/${jobseekerFolderId}`;
    } else {
      const createdFolder = await drive.files.create({
        requestBody: {
          name: jobseekerFolderName,
          mimeType: "application/vnd.google-apps.folder",
          parents: [customerDriveFolderId],
        },
        fields: "id, name, webViewLink",
      });
      jobseekerFolderId = createdFolder.data.id!;
      jobseekerWebViewLink = createdFolder.data.webViewLink || `https://drive.google.com/drive/folders/${jobseekerFolderId}`;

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
        driveFolderWebViewLink: jobseekerWebViewLink || `https://drive.google.com/drive/folders/${jobseekerFolderId}`,
      })
    );
  } catch (error: any) {
    console.error("[ensure-jobseeker-folder] Error:", error?.response?.data || error?.message || error);
    const message = error?.response?.data?.error?.message || error?.message || "Unknown Drive error";
    res.statusCode = error?.response?.status || 500;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ error: message }));
  }
}
