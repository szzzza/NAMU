import type { IncomingMessage, ServerResponse } from "http";
import { google } from "googleapis";
import { getAdminDb } from "../server/firebaseAdmin.ts";

const cleanEnv = (val?: string) =>
  val?.trim().replace(/^"|"$/g, "").replace(/^'|'$/g, "");

function getOAuth2Client() {
  const adminClientId = cleanEnv(process.env.ADMIN_GOOGLE_CLIENT_ID);
  const adminClientSecret = cleanEnv(process.env.ADMIN_GOOGLE_CLIENT_SECRET);
  const adminRefreshToken = cleanEnv(process.env.ADMIN_GOOGLE_REFRESH_TOKEN);

  if (!adminClientId || !adminClientSecret || !adminRefreshToken) {
    throw new Error(
      "Admin Google Drive credentials are not fully configured in environment variables."
    );
  }
  const client = new google.auth.OAuth2(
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
      // Non-critical permission sharing warning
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
    const { customerId, customerName, userEmail } = body;

    if (!customerId) {
      res.statusCode = 400;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ error: "Missing customerId" }));
      return;
    }

    const client = getOAuth2Client();
    const drive = google.drive({ version: "v3", auth: client });

    // 1. Ensure "고객문서" under root folder "NAMU_Uploads"
    const rootFolder = await getFolderId(drive, null, "NAMU_Uploads", userEmail);
    const customerDocsFolder = await getFolderId(drive, rootFolder, "고객문서", userEmail);

    // Check Firestore to see if customer already has a driveFolderId or name
    let db: any = null;
    try {
      db = getAdminDb();
    } catch (e) {
      console.warn("[ensure-customer-folder] Firebase Admin not initialized:", e);
    }

    let existingDriveFolderId = null;
    let resolvedCustomerName = (customerName || "").trim();

    if (db) {
      try {
        const docRef = db.collection("customers").doc(customerId);
        const docSnap = await docRef.get();
        if (docSnap.exists) {
          const cData = docSnap.data() || {};
          existingDriveFolderId = cData.driveFolderId || null;
          if (!resolvedCustomerName) {
            const nameKor = cData.nameKor?.trim();
            const name = cData.name?.trim();
            if (nameKor && name && name !== nameKor) {
              resolvedCustomerName = `${nameKor}(${name})`;
            } else {
              resolvedCustomerName = nameKor || name || "고객";
            }
          }
        }
      } catch (dbErr) {
        console.error("Failed to fetch customer from Firestore:", dbErr);
      }
    }

    if (!resolvedCustomerName) {
      resolvedCustomerName = "고객";
    }

    // 2. Ensure customer folder: "{고객이름}_{customerId 앞 6자리}"
    const prefix = customerId.substring(0, 6);
    const customerFolderName = `${resolvedCustomerName}_${prefix}`;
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
        customerFolder = searchRes.data.files[0].id;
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

      if (db && customerFolder) {
        try {
          await db.collection("customers").doc(customerId).set(
            { driveFolderId: customerFolder },
            { merge: true }
          );
        } catch (dbErr) {
          console.error("Failed to save driveFolderId to Firestore:", dbErr);
        }
      }
    }

    // 3. Ensure subfolders
    const passportFolder = await getFolderId(drive, customerFolder, "여권", userEmail);
    const arcFolder = await getFolderId(drive, customerFolder, "외국인등록증", userEmail);
    const commonFolder = await getFolderId(drive, customerFolder, "공통서류", userEmail);
    const etcFolder = await getFolderId(drive, customerFolder, "기타", userEmail);

    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(
      JSON.stringify({
        folderId: customerFolder,
        subfolders: {
          passport: passportFolder,
          alien_registration_card: arcFolder,
          common: commonFolder,
          etc: etcFolder,
        },
      })
    );
  } catch (error: any) {
    console.error("[ensure-customer-folder] Error:", error?.response?.data || error?.message || error);
    const message = error?.response?.data?.error?.message || error?.message || "Unknown Drive error";
    res.statusCode = error?.response?.status || 500;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ error: message }));
  }
}
