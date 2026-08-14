import "dotenv/config";
import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import multer from "multer";
import { google } from "googleapis";
import { Readable } from "stream";
import axios from "axios";
import fs from "fs";
import * as cheerio from "cheerio";
import cron from 'node-cron';
import { getAdminDb, getAuth } from "./server/firebaseAdmin.ts";

const getDirname = () => {
  try {
    if (typeof __dirname !== "undefined") {
      return __dirname;
    }
  } catch (e) {}
  return process.cwd();
};

const __app_dirname = getDirname();
const upload = multer({
  storage: multer.diskStorage({}), // Uses system temp dir
  limits: { fileSize: 1024 * 1024 * 1024 }, // 1GB limit
});

const app = express();
const PORT = 3000;

app.use(express.json({ limit: "500mb" }));
app.use(express.urlencoded({ limit: "500mb", extended: true }));

  const cleanEnv = (val?: string) =>
    val?.trim().replace(/^"|"$/g, "").replace(/^'|'$/g, "");

  const adminClientId = cleanEnv(process.env.ADMIN_GOOGLE_CLIENT_ID);
  const adminClientSecret = cleanEnv(process.env.ADMIN_GOOGLE_CLIENT_SECRET);
  const adminRefreshToken = cleanEnv(process.env.ADMIN_GOOGLE_REFRESH_TOKEN);

  function getOAuth2Client() {
    if (!adminClientId || !adminClientSecret || !adminRefreshToken) {
      throw new Error(
        "Admin Google Drive credentials are not fully configured in environment variables.",
      );
    }
    const client = new google.auth.OAuth2(
      adminClientId,
      adminClientSecret,
      process.env.APP_URL || "https://developers.google.com/oauthplayground",
    );
    client.setCredentials({ refresh_token: adminRefreshToken });
    return client;
  }

  // Helper to ensure nested folders
  const pendingFolderRequests: Record<string, Promise<string>> = {};

  async function getFolderId(
    drive: any,
    parentId: string | null,
    name: string,
    userEmail?: string,
  ): Promise<string> {
    const cacheKey = `${parentId || "root"}_${name}`;

    if (pendingFolderRequests[cacheKey]) {
      return pendingFolderRequests[cacheKey];
    }

    const promise = (async () => {
      try {
        const q = parentId
          ? `mimeType='application/vnd.google-apps.folder' and name='${name}' and '${parentId}' in parents and trashed=false`
          : `mimeType='application/vnd.google-apps.folder' and name='${name}' and trashed=false`;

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

        // Grant permission to user if email is provided
        if (userEmail && folderId) {
          try {
            console.log(
              `Granting 'writer' permission to ${userEmail} for folder ${folderId}`,
            );
            await drive.permissions.create({
              fileId: folderId,
              requestBody: {
                role: "writer",
                type: "user",
                emailAddress: userEmail,
              },
            });
          } catch (err: any) {
            console.warn(
              `Note: Could not grant permission to ${userEmail}:`,
              err.message,
            );
          }
        }
        return folderId;
      } finally {
        setTimeout(() => {
          delete pendingFolderRequests[cacheKey];
        }, 2000); // cache for 2 seconds
      }
    })();

    pendingFolderRequests[cacheKey] = promise;
    return promise;
  }

  async function syncGroupedDataToSpreadsheets(
    drive: any, 
    sheetsApi: any, 
    groupedData: Record<string, Record<string, any[]>>, 
    categoryFolderName: string, 
    spreadsheetTitlePrefix: string, 
    userEmail: string | undefined, 
    headers: string[],
    mapRow: (item: any) => any[]
  ) {
    const rootFolder = await getFolderId(drive, null, "NAMU_Uploads", userEmail);
    const categoryFolder = await getFolderId(drive, rootFolder, categoryFolderName, userEmail);

    const urls: string[] = [];

    for (const [year, monthsData] of Object.entries(groupedData)) {
      const spreadsheetTitle = `${spreadsheetTitlePrefix}_${year}`;
      
      const listRes = await drive.files.list({
        q: `mimeType='application/vnd.google-apps.spreadsheet' and name='${spreadsheetTitle}' and '${categoryFolder}' in parents and trashed=false`,
        includeItemsFromAllDrives: true,
        supportsAllDrives: true,
        corpora: "allDrives",
      });

      let spreadsheetId = listRes.data.files?.[0]?.id;

      if (!spreadsheetId) {
        const driveRes = await drive.files.create({
          requestBody: {
            name: spreadsheetTitle,
            mimeType: "application/vnd.google-apps.spreadsheet",
            parents: [categoryFolder],
          },
          fields: "id",
        });
        spreadsheetId = driveRes.data.id;

        if (userEmail && spreadsheetId) {
          try {
            await drive.permissions.create({
              fileId: spreadsheetId,
              requestBody: { role: "writer", type: "user", emailAddress: userEmail },
            });
          } catch (e) {}
        }
      }

      urls.push(`https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`);

      const spreadsheet = await sheetsApi.spreadsheets.get({ spreadsheetId: spreadsheetId! });
      const existingSheets = spreadsheet.data.sheets?.map((s: any) => s.properties?.title) || [];

      for (const [month, items] of Object.entries(monthsData)) {
        const sheetName = `${parseInt(month, 10)}월`;

        if (!existingSheets.includes(sheetName)) {
          await sheetsApi.spreadsheets.batchUpdate({
            spreadsheetId: spreadsheetId!,
            requestBody: {
              requests: [{ addSheet: { properties: { title: sheetName } } }],
            },
          });
          existingSheets.push(sheetName);
        } else {
          await sheetsApi.spreadsheets.values.clear({
            spreadsheetId: spreadsheetId!,
            range: `'${sheetName}'!A:Z`,
          }).catch(() => {});
        }

        const values = [headers, ...items.map(mapRow)];
        await sheetsApi.spreadsheets.values.update({
          spreadsheetId: spreadsheetId!,
          range: `'${sheetName}'!A1`,
          valueInputOption: "USER_ENTERED",
          requestBody: { values },
        });
      }

      const updatedSpreadsheet = await sheetsApi.spreadsheets.get({ spreadsheetId: spreadsheetId! });
      if (updatedSpreadsheet.data.sheets) {
        const sheetsToFormat = updatedSpreadsheet.data.sheets.filter((s: any) => s.properties?.title?.endsWith("월"));
        const requests: any[] = [];
        for (const sheet of sheetsToFormat) {
          requests.push({
            updateSheetProperties: {
              properties: {
                sheetId: sheet.properties?.sheetId,
                gridProperties: { frozenRowCount: 1 },
              },
              fields: "gridProperties.frozenRowCount",
            },
          });
          requests.push({
            repeatCell: {
              range: {
                sheetId: sheet.properties?.sheetId,
                startRowIndex: 0,
                endRowIndex: 1,
              },
              cell: {
                userEnteredFormat: {
                  backgroundColor: { red: 0.9, green: 0.9, blue: 0.9 },
                  textFormat: { bold: true },
                  horizontalAlignment: "CENTER",
                },
              },
              fields: "userEnteredFormat(backgroundColor,textFormat,horizontalAlignment)",
            },
          });
        }
        if (requests.length > 0) {
          try {
            await sheetsApi.spreadsheets.batchUpdate({
              spreadsheetId: spreadsheetId!,
              requestBody: { requests },
            });
          } catch (e) {}
        }

        const defaultSheet = updatedSpreadsheet.data.sheets.find(
          (s: any) => s.properties?.title === "시트1" || s.properties?.title === "Sheet1"
        );
        if (defaultSheet && existingSheets.length > 1) {
          try {
            await sheetsApi.spreadsheets.batchUpdate({
              spreadsheetId: spreadsheetId!,
              requestBody: {
                requests: [{ deleteSheet: { sheetId: defaultSheet.properties?.sheetId } }],
              },
            });
          } catch (e) {}
        }
      }
    }
    return urls;
  }

  async function restoreGroupedDataFromSpreadsheets(
    drive: any,
    sheetsApi: any,
    categoryFolderName: string,
    spreadsheetTitlePrefix: string
  ) {
    const rootRes = await drive.files.list({
      q: `name = 'NAMU_Uploads' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
      fields: "files(id)",
      includeItemsFromAllDrives: true,
      supportsAllDrives: true,
      corpora: "allDrives",
    });
    const rootId = rootRes.data.files?.[0]?.id;
    if (!rootId) return [];

    const folderRes = await drive.files.list({
      q: `name = '${categoryFolderName}' and '${rootId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
      fields: "files(id)",
    });
    const folderId = folderRes.data.files?.[0]?.id;
    if (!folderId) return [];

    const listRes = await drive.files.list({
      q: `mimeType='application/vnd.google-apps.spreadsheet' and name contains '${spreadsheetTitlePrefix}_' and '${folderId}' in parents and trashed=false`,
      fields: "files(id)",
    });
    const spreadsheets = listRes.data.files || [];
    
    let allLogs: any[] = [];

    for (const sheetFile of spreadsheets) {
      if (!sheetFile.id) continue;
      
      const spreadsheet = await sheetsApi.spreadsheets.get({ spreadsheetId: sheetFile.id });
      const sheets = spreadsheet.data.sheets || [];
      
      for (const sheet of sheets) {
        const sheetName = sheet.properties?.title;
        if (!sheetName || !sheetName.endsWith("월")) continue;

        try {
          const valuesRes = await sheetsApi.spreadsheets.values.get({
            spreadsheetId: sheetFile.id,
            range: `'${sheetName}'!A1:Z2000`,
          });
          const rows = valuesRes.data.values;
          if (!rows || rows.length < 2) continue;

          const headers = rows[0];
          const pageLogs = rows.slice(1).map((row: any) => {
            return headers.reduce((obj: any, header: string, i: number) => {
              obj[header] = row[i];
              return obj;
            }, {});
          });
          allLogs = allLogs.concat(pageLogs);
        } catch (e) {}
      }
    }
    return allLogs;
  }


  app.get("/api/health", (req, res) => {
    res.json({ status: "ok", time: new Date().toISOString() });
  });

  app.post("/api/drive-upload-session", async (req, res) => {
    console.log("POST /api/drive-upload-session requested");
    try {
      const { folderId, filename, contentType, fileSize, origin } = req.body;
      console.log("Session request body:", {
        folderId,
        filename,
        contentType,
        fileSize,
        origin,
      });

      if (!folderId || !filename) {
        return res.status(400).json({ error: "Missing folderId or filename" });
      }

      console.log(
        `Creating upload session for ${filename} in folder ${folderId} with origin ${origin}`,
      );

      const client = getOAuth2Client();
      const tokenRes = await client.getAccessToken();

      const sessionRes = await axios.post(
        `https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable`,
        {
          name: filename,
          parents: [folderId],
        },
        {
          headers: {
            Authorization: `Bearer ${tokenRes.token}`,
            "X-Upload-Content-Type": contentType || "application/octet-stream",
            "X-Upload-Content-Length": fileSize.toString(),
            "Content-Type": "application/json; charset=UTF-8",
            Origin: origin, // CRITICAL: Tell Google which origin will perform the PUT
          },
        },
      );

      const uploadUrl = sessionRes.headers.location;
      if (!uploadUrl) {
        throw new Error("Google did not return an upload URL");
      }

      res.json({ uploadUrl });
    } catch (error: any) {
      console.error(
        "Failed to create upload session:",
        error.response?.data || error.message,
      );
      const message = error.response?.data?.error?.message || error.message;
      res.status(500).json({ error: message });
    }
  });

  app.get("/api/config", (req, res) => {
    res.json({
      googleClientId:
        process.env.VITE_GOOGLE_CLIENT_ID ||
        process.env.ADMIN_GOOGLE_CLIENT_ID ||
        "",
    });
  });

  app.post("/api/ensure-folder", async (req, res) => {
    console.log("POST /api/ensure-folder requested");
    try {
      const { category, userName, taskFolder, userEmail } = req.body;
      console.log("Ensure-folder request body:", {
        category,
        userName,
        taskFolder,
        userEmail,
      });
      const client = getOAuth2Client();
      const drive = google.drive({ version: "v3", auth: client });

      console.log(
        `Ensuring folder structure for: ${category} / ${userName} / ${taskFolder || ""}`,
      );
      const rootFolder = await getFolderId(
        drive,
        null,
        "NAMU_Uploads",
        userEmail,
      );
      const catFolder = await getFolderId(
        drive,
        rootFolder,
        category || "Others",
        userEmail,
      );
      const userFolder = await getFolderId(
        drive,
        catFolder,
        userName || "Unknown",
        userEmail,
      );

      let targetFolder = userFolder;
      if (taskFolder) {
        targetFolder = await getFolderId(
          drive,
          userFolder,
          taskFolder,
          userEmail,
        );
      }

      res.json({ folderId: targetFolder });
    } catch (error: any) {
      console.error("Critical error in ensure-folder:", error);
      const message =
        error.response?.data?.error?.message ||
        error.message ||
        "Unknown Drive error";
      res.status(error.response?.status || 500).json({ error: message });
    }
  });

  app.post("/api/ensure-customer-folder", async (req, res) => {
    console.log("POST /api/ensure-customer-folder requested");
    try {
      const { customerId, customerName, userEmail } = req.body;
      console.log("ensure-customer-folder request body:", {
        customerId,
        customerName,
        userEmail,
      });

      if (!customerId || !customerName) {
        return res.status(400).json({ error: "Missing customerId or customerName" });
      }

      const client = getOAuth2Client();
      const drive = google.drive({ version: "v3", auth: client });

      // 1. Ensure "고객문서" under root folder "NAMU_Uploads"
      const rootFolder = await getFolderId(
        drive,
        null,
        "NAMU_Uploads",
        userEmail,
      );
      const customerDocsFolder = await getFolderId(
        drive,
        rootFolder,
        "고객문서",
        userEmail,
      );

      // Check Firestore to see if customer already has a driveFolderId
      const db = getAdminDb();
      let existingDriveFolderId = null;
      if (db) {
        try {
          const docRef = db.collection("customers").doc(customerId);
          const docSnap = await docRef.get();
          if (docSnap.exists) {
            existingDriveFolderId = docSnap.data().driveFolderId;
          }
        } catch (dbErr) {
          console.error("Failed to fetch customer from Firestore in ensure-customer-folder:", dbErr);
        }
      }

      // 2. Ensure customer folder: "고객이름_customerId앞6자리"
      const prefix = customerId.substring(0, 6);
      const customerFolderName = `${customerName}_${prefix}`;
      
      let customerFolder = existingDriveFolderId;
      
      // If no folder exists in DB, check Drive by name to avoid duplicates (idempotency)
      if (!customerFolder) {
        const searchRes = await drive.files.list({
          q: `mimeType='application/vnd.google-apps.folder' and name='${customerFolderName}' and '${customerDocsFolder}' in parents and trashed=false`,
          fields: "files(id)",
          includeItemsFromAllDrives: true,
          supportsAllDrives: true,
          corpora: "allDrives",
        });
        if (searchRes.data.files && searchRes.data.files.length > 0) {
          customerFolder = searchRes.data.files[0].id;
        } else {
          // Create new folder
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

        // Save it to Firestore
        if (db && customerFolder) {
          try {
            await db.collection("customers").doc(customerId).set({
              driveFolderId: customerFolder
            }, { merge: true });
          } catch (dbErr) {
            console.error("Failed to save driveFolderId to Firestore:", dbErr);
          }
        }
      }

      // 3. Ensure subfolders: "여권", "외국인등록증", "공통서류", "기타" (4 core folders)
      const passportFolder = await getFolderId(drive, customerFolder, "여권", userEmail);
      const arcFolder = await getFolderId(drive, customerFolder, "외국인등록증", userEmail);
      const commonFolder = await getFolderId(drive, customerFolder, "공통서류", userEmail);
      const etcFolder = await getFolderId(drive, customerFolder, "기타", userEmail);

      res.json({
        folderId: customerFolder,
        subfolders: {
          passport: passportFolder,
          alien_registration_card: arcFolder,
          common: commonFolder,
          etc: etcFolder,
        }
      });
    } catch (error: any) {
      console.error("Critical error in ensure-customer-folder:", error);
      const message =
        error.response?.data?.error?.message ||
        error.message ||
        "Unknown Drive error";
      res.status(error.response?.status || 500).json({ error: message });
    }
  });

  app.get("/api/templates", async (req, res) => {
    try {
      const client = getOAuth2Client();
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
      if (!rootId) return res.json([]);

      const templatesRootRes = await drive.files.list({
        q: `name = '서식관리' and '${rootId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
        fields: "files(id)",
      });
      const templatesRootId = templatesRootRes.data.files?.[0]?.id;
      if (!templatesRootId) return res.json([]);

      // 2. List categories (folders)
      const categoriesRes = await drive.files.list({
        q: `'${templatesRootId}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
        fields: "files(id, name)",
      });

      const categories = categoriesRes.data.files || [];
      const allTemplates: any[] = [];

      // 3. List files in each category
      for (const cat of categories) {
        // Fetch files directly in category folder
        const directFilesRes = await drive.files.list({
          q: `'${cat.id}' in parents and mimeType != 'application/vnd.google-apps.folder' and trashed = false`,
          fields: "files(id, name, mimeType, webViewLink, size, createdTime)",
        });
        const directFiles = directFilesRes.data.files || [];
        
        // Fetch subfolders
        const subfoldersRes = await drive.files.list({
          q: `'${cat.id}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
          fields: "files(id, name)",
        });
        const subfolders = subfoldersRes.data.files || [];
        
        let allCategoryFiles = [...directFiles];
        
        for (const folder of subfolders) {
          const subFilesRes = await drive.files.list({
            q: `'${folder.id}' in parents and mimeType != 'application/vnd.google-apps.folder' and trashed = false`,
            fields: "files(id, name, mimeType, webViewLink, size, createdTime)",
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

      res.json(allTemplates);
    } catch (error: any) {
      console.error("Error fetching templates:", error);
      const message = error.response?.data?.error?.message || error.message;
      res.status(500).json({ error: message });
    }
  });

  app.post("/api/ensure-template-folder", async (req, res) => {
    try {
      const { category, templateName } = req.body;
      const client = getOAuth2Client();
      const drive = google.drive({ version: "v3", auth: client });

      const rootFolder = await getFolderId(drive, null, "NAMU_Uploads");
      const templatesRoot = await getFolderId(drive, rootFolder, "서식관리");
      const catFolder = await getFolderId(
        drive,
        templatesRoot,
        category || "Others",
      );

      let targetFolderId = catFolder;
      if (templateName) {
        targetFolderId = await getFolderId(drive, catFolder, templateName.replace(/\//g, "_"));
      }

      res.json({ folderId: targetFolderId });
    } catch (error: any) {
      console.error("Error in ensure-template-folder:", error);
      const message = error.response?.data?.error?.message || error.message;
      res.status(500).json({ error: message });
    }
  });

  app.post("/api/ensure-markdown-images-folder", async (req, res) => {
    try {
      const { subFolder, paths } = req.body;
      const client = getOAuth2Client();
      const drive = google.drive({ version: "v3", auth: client });

      let imagesFolder = await getFolderId(drive, null, "NAMU_Uploads");
      
      if (paths && Array.isArray(paths)) {
        for (const path of paths) {
          imagesFolder = await getFolderId(drive, imagesFolder, path);
        }
      } else {
        imagesFolder = await getFolderId(drive, imagesFolder, "MarkdownImages");
        if (subFolder) {
          imagesFolder = await getFolderId(drive, imagesFolder, subFolder);
        }
      }

      res.json({ folderId: imagesFolder });
    } catch (error: any) {
      console.error("Error in ensure-markdown-images-folder:", error);
      const message = error.response?.data?.error?.message || error.message;
      res.status(500).json({ error: message });
    }
  });

  app.post("/api/cleanup-markdown-images", async (req, res) => {
    try {
      const { deletedFileIds, title, paths } = req.body;
      const client = getOAuth2Client();
      const drive = google.drive({ version: "v3", auth: client });

      if (deletedFileIds && Array.isArray(deletedFileIds)) {
        for (const fileId of deletedFileIds) {
          try {
            await drive.files.delete({ fileId });
          } catch (e: any) {
            console.warn(`Failed to delete file ${fileId}:`, e.message);
          }
        }
      }

      if (paths && Array.isArray(paths) && paths.length > 0) {
        let parentFolder = await getFolderId(drive, null, "NAMU_Uploads");
        for (let i = 0; i < paths.length - 1; i++) {
          parentFolder = await getFolderId(drive, parentFolder, paths[i]);
        }
        const leafTarget = paths[paths.length - 1];
        
        const titleRes = await drive.files.list({
          q: `name = '${leafTarget.replace(/'/g, "\\'")}' and '${parentFolder}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
          fields: "files(id)"
        });

        if (titleRes.data.files && titleRes.data.files.length > 0) {
          const folderId = titleRes.data.files[0].id;
          if (folderId) {
            const contentsRes = await drive.files.list({
              q: `'${folderId}' in parents and trashed = false`,
              fields: "files(id)",
              pageSize: 1
            });

            if (!contentsRes.data.files || contentsRes.data.files.length === 0) {
              await drive.files.delete({ fileId: folderId });
            }
          }
        }
      } else if (title) {
        const rootFolder = await getFolderId(drive, null, "NAMU_Uploads");
        const imagesFolder = await getFolderId(drive, rootFolder, "MarkdownImages");
        
        const titleRes = await drive.files.list({
          q: `name = '${title.replace(/'/g, "\\'")}' and '${imagesFolder}' in parents and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
          fields: "files(id)"
        });

        if (titleRes.data.files && titleRes.data.files.length > 0) {
          const folderId = titleRes.data.files[0].id;
          if (folderId) {
            const contentsRes = await drive.files.list({
              q: `'${folderId}' in parents and trashed = false`,
              fields: "files(id)",
              pageSize: 1
            });

            if (!contentsRes.data.files || contentsRes.data.files.length === 0) {
              await drive.files.delete({ fileId: folderId });
            }
          }
        }
      }

      res.json({ success: true });
    } catch (error: any) {
      console.error("Error in cleanup-markdown-images:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.post("/api/drive-upload", upload.single("file"), async (req, res) => {
    try {
      const { folderId, filename, makePublic } = req.body;
      const file = req.file;

      if (!file) return res.status(400).send("No file uploaded");

      const client = getOAuth2Client();
      const drive = google.drive({ version: "v3", auth: client });

      const media = {
        mimeType: file.mimetype,
        body: fs.createReadStream(file.path),
      };

      const driveRes = await drive.files.create({
        requestBody: {
          name: filename || file.originalname,
          parents: [folderId],
        },
        media: media,
        fields: "id, webViewLink, webContentLink",
      });

      if (makePublic === 'true' && driveRes.data.id) {
        try {
          await drive.permissions.create({
            fileId: driveRes.data.id,
            requestBody: {
              role: "reader",
              type: "anyone",
            },
          });
        } catch (permErr: any) {
          console.error("Failed to make file public:", permErr);
        }
      }

      // Cleanup temp file
      fs.unlink(file.path, (err) => {
        if (err) console.error("Temp file deletion failed:", err);
      });

      res.json(driveRes.data);
    } catch (error: any) {
      console.error("Server Drive upload error:", error);
      const message =
        error.response?.data?.error?.message ||
        error.message ||
        "Unknown Drive error";
      res.status(500).json({ error: message });
    }
  });

  app.post("/api/rename-drive-file", async (req, res) => {
    try {
      const { fileId, newName } = req.body;
      if (!fileId || !newName) {
        return res.status(400).json({ error: "fileId and newName are required" });
      }

      const client = getOAuth2Client();
      const drive = google.drive({ version: "v3", auth: client });

      const driveRes = await drive.files.update({
        fileId: fileId,
        requestBody: {
          name: newName,
        },
        fields: "id, name",
      });

      res.json({ success: true, file: driveRes.data });
    } catch (error: any) {
      console.error("Error in rename-drive-file:", error);
      const message =
        error.response?.data?.error?.message ||
        error.message ||
        "Unknown Drive error";
      res.status(500).json({ error: message });
    }
  });

  app.get("/api/drive-image/:fileId", async (req, res) => {
    try {
      const { fileId } = req.params;
      const client = getOAuth2Client();
      const drive = google.drive({ version: "v3", auth: client });

      // Fetch the actual file metadata (name and mimeType)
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

      // Set the correct Content-Type from metadata
      res.setHeader('Content-Type', mimeType);

      // Use encodeURIComponent to support non-ASCII characters in filename
      const encodedFileName = encodeURIComponent(fileName);

      // Set Content-Disposition to inline for images/PDFs, attachment for others
      if (mimeType.startsWith('image/') || mimeType === 'application/pdf') {
        res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodedFileName}`);
      } else {
        res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodedFileName}`);
      }

      response.data
        .on("end", () => {})
        .on("error", (err) => {
          console.error("Error downloading file:", err);
          res.status(500).send("Error downloading file");
        })
        .pipe(res);
    } catch (error: any) {
      const status = error.response?.status || 500;
      if (status === 404) {
        res.status(404).send("File not found");
      } else {
        console.error(`Error fetching drive file (${status}):`, error.message || error);
        res.status(status).send("Error fetching file");
      }
    }
  });

  app.delete("/api/drive-file/:fileId", async (req, res) => {
    try {
      const { fileId } = req.params;
      const client = getOAuth2Client();
      const drive = google.drive({ version: "v3", auth: client });
      await drive.files.delete({ fileId });
      res.json({ success: true });
    } catch (error: any) {
      if (error.response?.status === 404 || error.status === 404) {
        res.json({ success: true, message: "File already deleted" });
        return;
      }
      console.error("Error deleting from drive:", error);
      res.status(500).send(error.message);
    }
  });

  // Vite middleware for development
  app.delete("/api/drive-folder/:folderId", async (req, res) => {
    try {
      const { folderId } = req.params;
      const client = getOAuth2Client();
      const drive = google.drive({ version: "v3", auth: client });
      
      // Check if folder is empty
      const filesRes = await drive.files.list({
        q: `'${folderId}' in parents and trashed = false`,
        fields: "files(id)"
      });
      
      if (filesRes.data.files && filesRes.data.files.length === 0) {
        try {
          await drive.files.delete({ fileId: folderId });
          res.json({ success: true, deleted: true });
        } catch (error: any) {
          if (error.response?.status === 404 || error.status === 404) {
            res.json({ success: true, deleted: true, message: "Folder already deleted" });
            return;
          }
          throw error;
        }
      } else {
        res.json({ success: true, deleted: false, reason: "not_empty" });
      }
    } catch (error: any) {
      console.error("Error deleting drive folder:", error);
      res.status(500).send(error.message);
    }
  });

  app.delete("/api/drive-root-folder", async (req, res) => {
    try {
      const client = getOAuth2Client();
      const drive = google.drive({ version: "v3", auth: client });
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
          await drive.files.delete({ fileId: rootId });
        } catch (deleteError: any) {
          if (deleteError.response?.status !== 404 && deleteError.status !== 404) {
            throw deleteError;
          }
        }
      }
      res.json({ success: true, deleted: !!rootId });
    } catch (error: any) {
      console.error("Error deleting root drive folder:", error);
      res.status(500).send(error.message);
    }
  });

  // --- Safe Helper for Drive protection ---
  function isProtectedDriveId(folderId: string | null | undefined, folderName?: string): boolean {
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

  // --- Verification Helper ---
  async function verifyAdminUser(req: express.Request, res: express.Response) {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      res.status(401).json({ error: "인증되지 않은 요청입니다." });
      return null;
    }
    const idToken = authHeader.split("Bearer ")[1];
    try {
      const decodedToken = await getAuth().verifyIdToken(idToken);
      const db = getAdminDb();
      const userSnap = await db.collection("users").doc(decodedToken.uid).get();
      if (!userSnap.exists || userSnap.data().role !== "admin") {
        res.status(403).json({ error: "관리자 권한이 필요합니다." });
        return null;
      }
      return { uid: decodedToken.uid, email: decodedToken.email || userSnap.data().email };
    } catch (error) {
      console.error("[Auth] Failed to verify ID token:", error);
      res.status(401).json({ error: "유효하지 않은 토큰입니다." });
      return null;
    }
  }

  // Task Hard Delete Endpoint
  app.post("/api/task-hard-delete", async (req, res) => {
    try {
      const adminUser = await verifyAdminUser(req, res);
      if (!adminUser) return;

      const { taskId, idempotencyKey } = req.body;
      if (!taskId) {
        return res.status(400).json({ error: "taskId가 필요합니다." });
      }

      const db = getAdminDb();
      const opId = idempotencyKey || `task_hard_delete_${taskId}_${Date.now()}`;

      // Check existing operation
      const existingOp = await db.collection("deletion_operations").doc(opId).get();
      if (existingOp.exists) {
        const opData = existingOp.data();
        if (opData.status === "completed") {
          return res.json({
            success: true,
            status: "completed",
            message: "이미 완료된 삭제 작업입니다.",
            operation: opData
          });
        }
      }

      // Fetch task
      const taskDoc = await db.collection("tasks").doc(taskId).get();
      if (!taskDoc.exists) {
        return res.status(404).json({ error: "업무를 찾을 수 없습니다." });
      }
      const taskData = taskDoc.data();

      // Check soft-delete
      if (!taskData.isDeleted) {
        return res.status(400).json({ error: "업무가 먼저 휴지통으로 이동(soft-delete)되어야 합니다." });
      }

      let customerDriveFolderId: string | null = null;
      if (taskData.customerId) {
        const custDoc = await db.collection("customers").doc(taskData.customerId).get();
        if (custDoc.exists) {
          customerDriveFolderId = custDoc.data().driveFolderId || null;
        }
      }

      const taskFilesSnap = await db.collection("task_files").where("taskId", "==", taskId).get();
      const taskFilesList = taskFilesSnap.docs.map((d: any) => ({ id: d.id, ...d.data() }));

      const plannedFilesToDelete: any[] = [];

      for (const f of taskFilesList) {
        if (!f.driveFileId) continue;

        const otherTaskFiles = await db.collection("task_files")
          .where("driveFileId", "==", f.driveFileId)
          .get();
        const otherRefs = otherTaskFiles.docs.filter((d: any) => d.data().taskId !== taskId);

        const custDocsRefs = await db.collection("customer_documents")
          .where("driveFileId", "==", f.driveFileId)
          .get();

        if (otherRefs.length === 0 && custDocsRefs.docs.length === 0) {
          plannedFilesToDelete.push({ id: f.driveFileId, name: f.fileName || f.name || "Task File", type: "file" });
        } else {
          console.log(`[Task Delete] Preserved shared file ${f.driveFileId}`);
        }
      }

      if (taskData.driveFolderId) {
        const folderId = taskData.driveFolderId;
        const isRootFolder = folderId === "NAMU_Uploads" || folderId === customerDriveFolderId || isProtectedDriveId(folderId, taskData.driveFolderName);

        const refCusts = await db.collection("customers").where("driveFolderId", "==", folderId).get();
        const isCustomerRoot = refCusts.docs.length > 0;

        const refTasks = await db.collection("tasks").where("driveFolderId", "==", folderId).get();
        const isSharedFolder = refTasks.docs.filter((d: any) => d.id !== taskId).length > 0;

        if (!isRootFolder && !isCustomerRoot && !isSharedFolder) {
          plannedFilesToDelete.push({ id: folderId, name: taskData.driveFolderName || "Task Folder", type: "folder" });
        } else {
          console.warn(`[Task Delete] Task folder ${folderId} is protected.`);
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
        createdAt: new Date(),
        updatedAt: new Date(),
        requestedBy: adminUser.email || adminUser.uid
      };
      await db.collection("deletion_operations").doc(opId).set(operationData);

      const client = getOAuth2Client();
      const drive = google.drive({ version: "v3", auth: client });

      await db.collection("deletion_operations").doc(opId).update({ status: "deleting_drive", updatedAt: new Date() });

      const completedFiles: string[] = [];
      const failedFiles: any[] = [];

      for (const item of plannedFilesToDelete) {
        try {
          await drive.files.delete({ fileId: item.id });
          completedFiles.push(item.id);
        } catch (driveErr: any) {
          if (driveErr.response?.status === 404 || driveErr.status === 404) {
            completedFiles.push(item.id);
          } else {
            console.error(`[Task Delete] Drive item delete failure ${item.id}:`, driveErr);
            failedFiles.push({ id: item.id, error: driveErr.message || "Drive Error" });
          }
        }
      }

      await db.collection("deletion_operations").doc(opId).update({
        status: "deleting_metadata",
        completedFilesCount: completedFiles.length,
        failedFilesCount: failedFiles.length,
        completedFiles,
        failedFiles,
        updatedAt: new Date()
      });

      for (const f of taskFilesList) {
        try {
          await db.collection("task_files").doc(f.id).delete();
        } catch (err: any) {
          console.error(`[Task Delete] Firestore task_files delete failure ${f.id}:`, err);
        }
      }

      await db.collection("deletion_operations").doc(opId).update({ status: "deleting_task", updatedAt: new Date() });
      await db.collection("tasks").doc(taskId).delete();

      const finalStatus = failedFiles.length > 0 ? "partially_failed" : "completed";
      await db.collection("deletion_operations").doc(opId).update({
        status: finalStatus,
        updatedAt: new Date()
      });

      res.json({
        success: true,
        status: finalStatus,
        message: finalStatus === "completed" 
          ? "업무가 완전히 영구 삭제되었습니다." 
          : "업무가 영구 삭제되었으나 일부 드라이브 파일 삭제가 실패했습니다.",
        completedCount: completedFiles.length,
        failedCount: failedFiles.length,
        failedFiles
      });

    } catch (error: any) {
      console.error("[Task Delete] Internal error:", error);
      res.status(500).json({ error: error.message || "Internal server error" });
    }
  });

  // Customer Hard Delete Endpoint
  app.post("/api/customer-hard-delete", async (req, res) => {
    try {
      const adminUser = await verifyAdminUser(req, res);
      if (!adminUser) return;

      const { customerId, idempotencyKey } = req.body;
      if (!customerId) {
        return res.status(400).json({ error: "customerId가 필요합니다." });
      }

      const db = getAdminDb();
      const opId = idempotencyKey || `customer_hard_delete_${customerId}_${Date.now()}`;

      // Check existing operation
      const existingOp = await db.collection("deletion_operations").doc(opId).get();
      if (existingOp.exists) {
        const opData = existingOp.data();
        if (opData.status === "completed") {
          return res.json({
            success: true,
            status: "completed",
            message: "이미 완료된 고객 삭제 작업입니다.",
            operation: opData
          });
        }
      }

      // Fetch customer
      const custDoc = await db.collection("customers").doc(customerId).get();
      if (!custDoc.exists) {
        return res.status(404).json({ error: "고객을 찾을 수 없습니다." });
      }
      const custData = custDoc.data();

      // Check related tasks (must be zero)
      const relatedTasksSnap = await db.collection("tasks").where("customerId", "==", customerId).get();
      if (relatedTasksSnap.docs.length > 0) {
        return res.status(400).json({ 
          error: `이 고객은 연결된 업무가 ${relatedTasksSnap.docs.length}개 남아 있어 삭제할 수 없습니다. 모든 업무를 먼저 영구 삭제해야 합니다.` 
        });
      }

      const custDocsSnap = await db.collection("customer_documents").where("customerId", "==", customerId).get();
      const custDocsList = custDocsSnap.docs.map((d: any) => ({ id: d.id, ...d.data() }));

      const plannedFilesToDelete: any[] = [];

      for (const doc of custDocsList) {
        if (doc.driveFileId) {
          plannedFilesToDelete.push({ id: doc.driveFileId, name: doc.fileName || doc.name || "Customer Document", type: "file" });
        }
      }

      const rootFolderId = custData.driveFolderId;
      if (rootFolderId) {
        const isRootFolder = rootFolderId === "NAMU_Uploads" || rootFolderId === "고객문서" || isProtectedDriveId(rootFolderId, custData.driveFolderName);

        const refCusts = await db.collection("customers").where("driveFolderId", "==", rootFolderId).get();
        const isSharedFolder = refCusts.docs.filter((d: any) => d.id !== customerId).length > 0;

        if (!isRootFolder && !isSharedFolder) {
          plannedFilesToDelete.push({ id: rootFolderId, name: custData.driveFolderName || "Customer Root Folder", type: "folder" });
        } else {
          console.warn(`[Customer Delete] Customer root folder ${rootFolderId} is protected.`);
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
        requestedBy: adminUser.email || adminUser.uid
      };
      await db.collection("deletion_operations").doc(opId).set(operationData);

      const client = getOAuth2Client();
      const drive = google.drive({ version: "v3", auth: client });

      await db.collection("deletion_operations").doc(opId).update({ status: "deleting_drive", updatedAt: new Date() });

      const completedFiles: string[] = [];
      const failedFiles: any[] = [];

      for (const item of plannedFilesToDelete) {
        try {
          await drive.files.delete({ fileId: item.id });
          completedFiles.push(item.id);
        } catch (driveErr: any) {
          if (driveErr.response?.status === 404 || driveErr.status === 404) {
            completedFiles.push(item.id);
          } else {
            console.error(`[Customer Delete] Drive item delete failure ${item.id}:`, driveErr);
            failedFiles.push({ id: item.id, error: driveErr.message || "Drive Error" });
          }
        }
      }

      await db.collection("deletion_operations").doc(opId).update({
        status: "deleting_metadata",
        completedFilesCount: completedFiles.length,
        failedFilesCount: failedFiles.length,
        completedFiles,
        failedFiles,
        updatedAt: new Date()
      });

      for (const doc of custDocsList) {
        try {
          await db.collection("customer_documents").doc(doc.id).delete();
        } catch (err: any) {
          console.error(`[Customer Delete] Firestore customer_documents delete failure ${doc.id}:`, err);
        }
      }

      await db.collection("deletion_operations").doc(opId).update({ status: "deleting_customer", updatedAt: new Date() });
      await db.collection("customers").doc(customerId).delete();

      const finalStatus = failedFiles.length > 0 ? "partially_failed" : "completed";
      await db.collection("deletion_operations").doc(opId).update({
        status: finalStatus,
        updatedAt: new Date()
      });

      res.json({
        success: true,
        status: finalStatus,
        message: finalStatus === "completed" 
          ? "고객 정보가 완전히 영구 삭제되었습니다." 
          : "고객 정보가 영구 삭제되었으나 일부 드라이브 파일 삭제가 실패했습니다.",
        completedCount: completedFiles.length,
        failedCount: failedFiles.length,
        failedFiles
      });

    } catch (error: any) {
      console.error("[Customer Delete] Internal error:", error);
      res.status(500).json({ error: error.message || "Internal server error" });
    }
  });

let cachedHikoreaNotices: any[] = [];
let cachedHikoreaManuals: any[] = [];
let lastHikoreaFetchTime: number = 0;
let isFetchingHikorea = false;

const CACHE_FILE = process.env.VERCEL 
  ? path.join('/tmp', 'hikorea_cache.json')
  : path.join(__app_dirname, 'hikorea_cache.json');

const loadHikoreaCache = () => {
  try {
    if (fs.existsSync(CACHE_FILE)) {
      const data = fs.readFileSync(CACHE_FILE, 'utf-8');
      const parsed = JSON.parse(data);
      if (parsed.notices && Array.isArray(parsed.notices)) {
        cachedHikoreaNotices = parsed.notices;
        cachedHikoreaManuals = parsed.manuals || [];
        lastHikoreaFetchTime = parsed.lastFetchTime || 0;
      }
    }
  } catch (e: any) {
    console.error("Failed to load HiKorea cache file", e.message);
  }
};
loadHikoreaCache();

const saveHikoreaCache = () => {
  try {
    fs.writeFileSync(CACHE_FILE, JSON.stringify({
      notices: cachedHikoreaNotices,
      manuals: cachedHikoreaManuals,
      lastFetchTime: lastHikoreaFetchTime
    }));
  } catch (e: any) {
    console.error("Failed to save HiKorea cache file", e.message);
  }
};

const fetchHikoreaNotices = async () => {
  const timestampBuster = new Date().getTime();
  const targetUrl = `https://www.hikorea.go.kr/board/BoardListR.pt?BBS_SEQ=1&BBS_GB_CD=1&_=${timestampBuster}`;
  const apiKey = process.env.SCRAPING_ANT_API_KEY || 'c36f76be971e4e698f4f2cdf7f8850d1';
  let data: any = null;
  let fetchedDirectly = false;

  // 1. Try direct fetch first (fast, free, avoids ScrapingAnt errors)
  try {
    const directRes = await axios.get(targetUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
        'Accept-Language': 'ko-KR,ko;q=0.9,en-US;q=0.8,en;q=0.7'
      },
      timeout: 12000
    });
    if (directRes.status === 200 && directRes.data && directRes.data.includes('table')) {
      data = directRes.data;
      fetchedDirectly = true;
      console.log("Successfully fetched HiKorea notices directly");
    }
  } catch (err: any) {
    console.warn("Direct HiKorea fetch failed, trying ScrapingAnt:", err.message);
  }

  // 2. Fallback to ScrapingAnt if direct fetch failed
  if (!data) {
    try {
      const scrapingAntRes = await axios.get('https://api.scrapingant.com/v2/general', {
        params: {
          url: targetUrl,
          'x-api-key': apiKey,
          proxy_country: 'KR'
        },
        timeout: 25000
      });
      data = scrapingAntRes.data;
      console.log("Successfully fetched HiKorea notices via ScrapingAnt");
    } catch (err: any) {
      console.error("ScrapingAnt HiKorea fetch failed:", err.message);
    }
  }

  if (!data) {
    // Return early or set cached data if both failed, but do not crash
    console.error("Both direct fetch and ScrapingAnt failed to retrieve HiKorea notices");
    if (cachedHikoreaManuals.length === 0) {
        cachedHikoreaManuals = [
          {
            title: '260601 사증.체류 민원 자격별 안내 매뉴얼 수정 이력(공개).hwp',
            link: 'https://www.hikorea.go.kr/board/BoardNtcDetailR.pt?BBS_SEQ=1&BBS_GB_CD=BS10&NTCCTT_SEQ=1062&page=1'
          },
          {
            title: '260521 사증민원 자격별 안내 매뉴얼.hwp',
            link: 'https://www.hikorea.go.kr/board/BoardNtcDetailR.pt?BBS_SEQ=1&BBS_GB_CD=BS10&NTCCTT_SEQ=1062&page=1'
          },
          {
            title: '260601_체류민원_자격별_안내_매뉴얼(숙련기능인력 제도 개선사항 반영).hwp',
            link: 'https://www.hikorea.go.kr/board/BoardNtcDetailR.pt?BBS_SEQ=1&BBS_GB_CD=BS10&NTCCTT_SEQ=1062&page=1'
          }
        ];
    }
    lastHikoreaFetchTime = Date.now() - (1000 * 60 * 55); // Retry in 5 minutes
    return;
  }

  try {
    const $ = cheerio.load(data);
    const notices: any[] = [];
    $('table tbody tr').each((i, el) => {
      const isNoticeCell = $(el).find('td').eq(0).text().trim();
      const isNotice = isNoticeCell === 'Notice' || isNoticeCell === '공지' || isNoticeCell === '';
      const title = $(el).find('a').text().trim().replace(/\s+/g, ' ');
      const date = $(el).find('td').eq(4).text().trim() || $(el).find('td:last-child').text().trim();
      let link = $(el).find('a').attr('onclick');
      if (link && link.includes("'")) {
        const matches = link.match(/'([^']+)'/g);
        if (matches && matches.length >= 1) {
          const seq = matches[matches.length - 1].replace(/'/g, '');
          link = `https://www.hikorea.go.kr/board/BoardNtcDetailR.pt?BBS_SEQ_GB_CD=&BBS_SEQ=1&BBS_GB_CD=BS10&NTCCTT_SEQ=${seq}&page=1`;
        }
      } else {
        link = $(el).find('a').attr('href');
        if (link && !link.includes('http')) {
          link = `https://www.hikorea.go.kr${link}`;
        }
      }
      if (title && !title.includes('등록된')) {
        notices.push({ isNotice, title, date, link });
      }
    });

    if (notices.length > 0) {
      cachedHikoreaNotices = notices;
      
      // Also fetch manuals
      const manualsUrl = 'https://www.hikorea.go.kr/board/BoardNtcDetailR.pt?BBS_SEQ=1&BBS_GB_CD=BS10&NTCCTT_SEQ=1062&page=1';
      let manualsData: any = null;

      // Try direct first for manuals
      try {
        const directRes = await axios.get(manualsUrl, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
            'Accept-Language': 'ko-KR,ko;q=0.9,en-US;q=0.8,en;q=0.7'
          },
          timeout: 10000
        });
        if (directRes.status === 200 && directRes.data && directRes.data.includes('NTCCTT_SEQ')) {
          manualsData = directRes.data;
          console.log("Successfully fetched HiKorea manuals directly");
        }
      } catch (err: any) {
        console.warn("Direct HiKorea manuals fetch failed, trying ScrapingAnt:", err.message);
      }

      // Fallback to ScrapingAnt for manuals
      if (!manualsData) {
        try {
          const scrapingAntRes = await axios.get('https://api.scrapingant.com/v2/general', {
            params: { url: manualsUrl, 'x-api-key': apiKey, proxy_country: 'KR' },
            timeout: 45000
          });
          manualsData = scrapingAntRes.data;
          console.log("Successfully fetched HiKorea manuals via ScrapingAnt");
        } catch (err: any) {
          console.error("ScrapingAnt HiKorea manuals fetch failed:", err.message);
        }
      }

      if (manualsData) {
        const $m = cheerio.load(manualsData);
        const manuals: any[] = [];
        $m('a').each((i, el) => {
           const o = $m(el).attr('onclick');
           const t = $m(el).text().trim();
           if(t && (t.includes('pdf') || t.includes('hwp') || t.includes('doc') || (o && o.includes('ownload')) || (o && o.includes('file')))) {
             if (!manuals.find(m => m.title === t)) {
                manuals.push({ title: t, link: manualsUrl });
             }
           }
        });
        if (manuals.length > 0) {
            cachedHikoreaManuals = manuals;
            console.log("Successfully fetched manuals:", manuals.length);
        } else {
            console.log("No manuals found in the fetched page.");
        }
      } else {
         console.warn("Could not fetch manuals data from either method, keeping current or defaults");
      }
      
      lastHikoreaFetchTime = Date.now();
      saveHikoreaCache();
      console.log("Successfully fetched and cached HiKorea notices and manuals");
    } else {
      console.error("No notice items parsed from the page");
    }
  } catch (error: any) {
    console.error("Error parsing/fetching HiKorea notices:", error.message);
    // Add default manuals if empty
    if (cachedHikoreaManuals.length === 0) {
        cachedHikoreaManuals = [
          {
            title: '260601 사증.체류 민원 자격별 안내 매뉴얼 수정 이력(공개).hwp',
            link: 'https://www.hikorea.go.kr/board/BoardNtcDetailR.pt?BBS_SEQ=1&BBS_GB_CD=BS10&NTCCTT_SEQ=1062&page=1'
          },
          {
            title: '260521 사증민원 자격별 안내 매뉴얼.hwp',
            link: 'https://www.hikorea.go.kr/board/BoardNtcDetailR.pt?BBS_SEQ=1&BBS_GB_CD=BS10&NTCCTT_SEQ=1062&page=1'
          },
          {
            title: '260601_체류민원_자격별_안내_매뉴얼(숙련기능인력 제도 개선사항 반영).hwp',
            link: 'https://www.hikorea.go.kr/board/BoardNtcDetailR.pt?BBS_SEQ=1&BBS_GB_CD=BS10&NTCCTT_SEQ=1062&page=1'
          }
        ];
    }
    lastHikoreaFetchTime = Date.now() - (1000 * 60 * 55); // Retry in 5 minutes
  }
};

const getKSTDateComponents = () => {
  const utc = Date.now();
  const kstOffset = 9 * 60 * 60 * 1000;
  const kstDate = new Date(utc + kstOffset);
  
  const year = kstDate.getUTCFullYear();
  const month = kstDate.getUTCMonth() + 1; // 1-12
  const date = kstDate.getUTCDate();
  const day = kstDate.getUTCDay(); // 0 (Sun) to 6 (Sat)
  const hour = kstDate.getUTCHours();
  
  return { year, month, date, day, hour };
};

const isKoreanPublicHoliday = (year: number, month: number, date: number): boolean => {
  // Solar holidays (every year)
  if (month === 1 && date === 1) return true;
  if (month === 3 && date === 1) return true;
  if (month === 5 && date === 5) return true;
  if (month === 6 && date === 6) return true;
  if (month === 8 && date === 15) return true;
  if (month === 10 && date === 3) return true;
  if (month === 10 && date === 9) return true;
  if (month === 12 && date === 25) return true;

  // Year-specific holidays (Lunar New Year, Buddha's Birthday, Chuseok, and Substitution Holidays)
  if (year === 2026) {
    if (month === 2 && (date === 16 || date === 17 || date === 18 || date === 19)) return true;
    if (month === 5 && (date === 24 || date === 25)) return true;
    if (month === 9 && (date === 24 || date === 25 || date === 26 || date === 28)) return true;
  }
  
  if (year === 2027) {
    if (month === 2 && (date === 5 || date === 6 || date === 7 || date === 8 || date === 9)) return true;
    if (month === 5 && date === 13) return true;
    if (month === 9 && (date === 14 || date === 15 || date === 16 || date === 17)) return true;
  }

  if (year === 2028) {
    if (month === 1 && (date === 26 || date === 27 || date === 28 || date === 29)) return true;
    if (month === 5 && date === 2) return true;
    if (month === 10 && (date === 2 || date === 3 || date === 4 || date === 5)) return true;
  }

  return false;
};


const CACHE_TTL_MS = 1000 * 60 * 15; // 15 minutes
const jobContactCache = new Map<string, { data: any; timestamp: number }>();
const jobsCache = new Map<string, { data: any; timestamp: number }>();

app.get("/api/job-contact", async (req, res) => {
  try {
    const url = req.query.url;
    if (!url || typeof url !== 'string') return res.json({ contact: '', address: '' });
    
    const cached = jobContactCache.get(url);
    if (cached && (Date.now() - cached.timestamp < CACHE_TTL_MS)) {
      return res.json(cached.data);
    }

    // fetch the page
    const response = await axios.get(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, timeout: 12000 });
    const $ = cheerio.load(response.data);
    
    let contact = '';
    let address = '';

    const text = $('body').text().replace(/\s+/g, ' ');

    // Extract address
    const addrMatch = text.match(/(?:주소|근무지|근무지주소|사업장주소)[^\w가-힣]{0,10}([가-힣]+(?:도|시|군|구)[^<]{5,30}(?:동|로|길|리)\b[^<]{0,20})/);
    if (addrMatch) address = addrMatch[1].trim();

    // Remove fax numbers before extracting phone numbers
    const cleanedText = text.replace(/(?:팩스|fax|FAX)\s*:?\s*0[\d]+-\d{3,4}-\d{4}/g, '');

    // Extract phone numbers: 010-xxxx-xxxx, 02-xxx-xxxx, 051-xxx-xxxx
    const phoneMatches = cleanedText.match(/(0(?:2|3[1-3]|4[1-4]|5[1-5]|6[1-4]|10|11|16|17|18|19|50\d))-\d{3,4}-\d{4}/g);
    if (phoneMatches) {
       // Ignore 잡플로이 고객센터, 사람인 고객센터 etc.
       const filtered = [...new Set(phoneMatches)].filter(p => !['02-875-2134', '02-2025-4733'].includes(p));
       if (filtered.length > 0) {
         contact = filtered.join(', ');
       }
    } 
    
    if (!contact) {
       // fallback search
       const cMatch = cleanedText.match(/(?:전화번호|연락처|채용담당자|전화|문의|H\.P|휴대번호)[^\d]{0,10}((?:0(?:2|3[1-3]|4[1-4]|5[1-5]|6[1-4]|10))-?\d{3,4}-?\d{4})/);
       if (cMatch) contact = cMatch[1];
    }

    const result: any = { contact: contact || '상세 링크 참조', address: address || '상세 링크 참조' };

    if (url.includes('work24.go.kr')) {
      const extractThTd = (thText: string) => {
         let res = "";
         $('th').each((i, el) => {
           if ($(el).text().replace(/\s+/g, '').includes(thText.replace(/\s+/g, ''))) {
              res = $(el).next('td').text().replace(/\s+/g, ' ').trim();
           }
         });
         return res;
      };
      
      const jobDesc = $("strong:contains('직무내용')").closest('div').text().replace(/직무내용/, '').replace(/\s+/g, ' ').trim();
      const hw = extractThTd("학력");
      const kw = extractThTd("경력");
      const wage = extractThTd("임금 조건") || extractThTd("임금조건");
      const empType = extractThTd("고용 형태") || extractThTd("고용형태");
      const welfare = extractThTd("기타 복리후생") || $("h4:contains('복리후생')").parent().text().replace(/\s+/g, ' ').trim();
      const workType = extractThTd("근무 형태") || extractThTd("근무형태");
      const workTime = extractThTd("상세 근무시간") || extractThTd("상세근무시간") || extractThTd("근무시간");
      const prefs = extractThTd("우대조건");
      const otherPrefs = extractThTd("기타 우대사항");
      
      let applyMethod = "";
      $("strong:contains('접수 방법')").each((i, el) => {
         applyMethod = $(el).parent().next().text().replace(/\s+/g, ' ').trim();
      });
      if (!applyMethod) applyMethod = extractThTd("접수방법");
      
      let docs = "";
      $("strong:contains('제출 서류')").each((i, el) => {
         docs = $(el).parent().next().text().replace(/\s+/g, ' ').trim();
      });
      if (!docs) docs = extractThTd("제출서류");

      result.details = {
        jobDesc,
        education: hw,
        experience: kw,
        wage,
        empType,
        welfare,
        workType,
        workTime,
        preferences: prefs,
        otherPreferences: otherPrefs,
        applyMethod,
        documents: docs
      };
    }

    jobContactCache.set(url, { data: result, timestamp: Date.now() });
    
    return res.json(result);
  } catch (error) {
    return res.json({ contact: '상세 링크 참조', address: '상세 링크 참조' });
  }
});

app.get("/api/jobs", async (req, res) => {
  try {
    const page = String(req.query.page || "1");
    const type = String(req.query.type || "e74r");
    const search = String(req.query.search || "");
    const location = String(req.query.location || "");
    const task = String(req.query.task || "");
    
    const cacheKey = `${type}_${page}_${search}_${location}_${task}`;
    const cached = jobsCache.get(cacheKey);
    if (cached && (Date.now() - cached.timestamp < CACHE_TTL_MS)) {
      return res.json(cached.data);
    }

    const baseUrl = type === 'visa' 
      ? 'https://www.jobploy.kr/ko/recruit/list/visa'
      : 'https://www.jobploy.kr/ko/recruit/list/depopulation';
      
    // Build URL with query params
    const urlParams = new URLSearchParams();
    urlParams.append('page', page);
    if (search) urlParams.append('search', search);
    if (location) urlParams.append('location', location);
    if (task) urlParams.append('task', task);
    
    let jobs: any[] = [];
    let hasNextPage = false;

    if (type === 'visa') {
      const komateUrl = "https://komate.saramin.co.kr/recruits/list";
      const workonUrl = `https://workon.net/ko/recruit/?q=${encodeURIComponent(search)}&page=${page}`;
      
      const isLocationInLinkmateScope = (locationStr: string): boolean => {
        if (!locationStr) return false;
        const targetRegions = [
          "강화", "옹진", "연천", "가평", "제천", "보은", "옥천", "영동", "괴산", "단양", "공주", "보령", "논산", "금산", "부여", "서천", "청양", "예산", "태안",
          "담양", "곡성", "구례", "고흥", "보성", "화순", "장흥", "강진", "해남", "영암", "함평", "영광", "장성", "완도", "진도", "신안", "남원", "김제", "무주", "고창",
          "안동", "영주", "영천", "상주", "문경", "의성", "영양", "영덕", "청도", "고령", "성주", "봉화", "울진", "울릉", "정읍", "진안", "장수", "임실", "순창", "부안",
          "청송", "밀양", "의령", "함안", "창녕", "고성", "남해", "하동", "산청", "함양", "거창", "합천"
        ];
        return targetRegions.some(region => locationStr.includes(region));
      };

      const fetchWork24 = async () => {
        console.log("=== Firestore Verification for Work24 Query ===");
        const db = getAdminDb();
        if (!db) {
          throw new Error("Firestore Admin SDK could not be initialized");
        }

        try {
          // Check if we want to force crawl
          const isForced = req.query.crawl === 'true' || req.query.force === 'true' || req.query.sync === 'true';
          if (isForced) {
            console.log("Forced live crawl triggered by query parameter.");
            throw new Error("Forced crawl");
          }

          console.log("- Querying collection 'jobs' where site == 'work24' via Admin SDK...");
          const jobsSnapshot = await db.collection("jobs")
            .where("site", "==", "work24")
            .orderBy("createdAt", "desc")
            .get();
          console.log(`- Query successful. Found ${jobsSnapshot.size} documents in Firestore.`);
          
          let list = jobsSnapshot.docs.map((doc: any) => doc.data());
          if (search) {
            const s = String(search).toLowerCase();
            list = list.filter(j => 
              (j.title && j.title.toLowerCase().includes(s)) || 
              (j.company && j.company.toLowerCase().includes(s)) ||
              (j.description && j.description.toLowerCase().includes(s))
            );
          }
          
          if (list.length === 0) {
            // Treat as fallback if we have zero jobs in database (self-healing for fresh installs)
            throw new Error("No Work24 jobs found in Firestore (database may be empty)");
          }
          return { source: "firestore", data: list };
        } catch (e: any) {
          console.error("!!! Work24 Firestore fetch/force-crawl initiated !!!");
          console.warn("Performing full, robust LINKMATE-scoped live crawl from Work24...");
          
          try {
            const REGION_GROUPS = [
              // Group 1
              "23310;23320;41800;41820;43150;43320;43330;43340;43370;43800;44150;44180;44230;44710;44760;44770;44790;44810;44825",
              // Group 2
              "46710;46720;46730;46770;46780;46790;46800;46810;46820;46830;46840;46860;46870;46880;46890;46910;45190;45210;45720;45790",
              // Group 3
              "47170;47190;47230;47250;47280;47720;47750;47760;47820;47830;47840;47920;47930;47940;45180;45710;45730;45740;45750;45800",
              // Group 4
              "47730;48270;48720;48730;48740;48820;48840;48850;48860;48870;48880;48890"
            ];

            let allScrapedJobs: any[] = [];
            let crawlSuccess = true;

            for (let p = 1; p <= 20; p++) {
              console.log(`[Work24 Crawler] Crawling page ${p}...`);
              const groupPromises = REGION_GROUPS.map(async (groupCodes, groupIdx) => {
                try {
                  const url = `https://www.work24.go.kr/wk/a/b/1200/retriveDtlEmpSrchList.do`;
                  const queryParams = new URLSearchParams({
                    resultCnt: "10",
                    currentPageNo: String(p),
                    pageIndex: String(p),
                    sortField: "DATE",
                    sortOrderBy: "DESC",
                    emplymShpCd: "10",
                    jobsCd: "10;11;12;13",
                    multiRegCd: groupCodes,
                    keyword: search || "외국인",
                    srcKeyword: search || "외국인"
                  });

                  const res = await axios.get(`${url}?${queryParams.toString()}`, {
                    headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36" },
                    timeout: 10000
                  });

                  if (res.status !== 200 || !res.data) {
                    throw new Error(`Invalid response status ${res.status}`);
                  }

                  const $ = cheerio.load(res.data);
                  const parsedGroupJobs: any[] = [];

                  $('tbody tr').each((_, el) => {
                    const td = $(el).find('td.al_left');
                    if (td.length > 0) {
                      const company = td.find('.cp_name').text().trim();
                      const titleEl = td.find('a[data-emp-detail]');
                      const title = titleEl.text().trim();
                      const href = titleEl.attr('href');
                      let link = href ? (href.startsWith('http') ? href : "https://www.work24.go.kr" + href) : "";

                      if (company && title && link) {
                        parsedGroupJobs.push({
                          company,
                          title,
                          link,
                          regionGroup: groupIdx + 1
                        });
                      }
                    }
                  });

                  return { success: true, jobs: parsedGroupJobs };
                } catch (err: any) {
                  console.error(`[Work24 Crawler] Error in page ${p}, group ${groupIdx + 1}:`, err.message || err);
                  return { success: false, jobs: [] };
                }
              });

              const groupResults = await Promise.all(groupPromises);
              const hasFailure = groupResults.some(r => !r.success);

              if (hasFailure) {
                console.error(`[Work24 Crawler] Crawling page ${p} failed due to one or more group request failures. Complete failure trigger!`);
                crawlSuccess = false;
                break;
              }

              const pageItems = groupResults.flatMap(r => r.jobs);
              if (pageItems.length === 0) {
                console.log(`[Work24 Crawler] No more jobs found across all groups at page ${p}. Stopping loop.`);
                break;
              }

              allScrapedJobs.push(...pageItems);
            }

            if (!crawlSuccess) {
              throw new Error("Work24 crawler completeness failure (one of the page/group queries failed)");
            }

            console.log(`[Work24 Crawler] Crawling successfully completed. Scraped total of ${allScrapedJobs.length} jobs.`);

            // Deduplicate
            const uniqueScrapedJobs: any[] = [];
            const seenAuthNos = new Set<string>();
            const seenUrls = new Set<string>();

            const getWantedAuthNo = (link: string): string | null => {
              const match = link.match(/wantedAuthNo=([A-Z0-9]+)/);
              return match ? match[1] : null;
            };

            allScrapedJobs.forEach(job => {
              const authNo = getWantedAuthNo(job.link);
              if (authNo) {
                if (!seenAuthNos.has(authNo)) {
                  seenAuthNos.add(authNo);
                  uniqueScrapedJobs.push({ ...job, wantedAuthNo: authNo });
                }
              } else {
                if (!seenUrls.has(job.link)) {
                  seenUrls.add(job.link);
                  uniqueScrapedJobs.push(job);
                }
              }
            });

            console.log(`[Work24 Crawler] Deduplicated to ${uniqueScrapedJobs.length} unique jobs.`);

            // Synchronize back to Firestore
            if (uniqueScrapedJobs.length > 0) {
              const batch = db.batch();
              const crawledAuthNos: string[] = [];

              uniqueScrapedJobs.forEach((item: any) => {
                const authNo = item.wantedAuthNo || `scraped_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
                crawledAuthNos.push(authNo);

                const docRef = db.collection("jobs").doc(`work24_${authNo}`);
                
                let regionGroupName = "";
                const rg = Number(item.regionGroup);
                if (rg === 1) regionGroupName = "인천·경기·충북·충남";
                else if (rg === 2) regionGroupName = "전남·전북";
                else if (rg === 3) regionGroupName = "경북·전북";
                else if (rg === 4) regionGroupName = "경북·경남";

                batch.set(docRef, {
                  site: "work24",
                  searchScope: "linkmate",
                  regionGroup: item.regionGroup,
                  regionGroupName,
                  wantedAuthNo: authNo,
                  title: item.title,
                  company: item.company,
                  detailUrl: item.link,
                  updatedAt: new Date(),
                  createdAt: new Date()
                }, { merge: true });
              });

              await batch.commit();
              console.log(`[Work24 Sync] Successfully committed ${uniqueScrapedJobs.length} jobs to Firestore.`);

              // --- Deletion Logic Scoped to LINKMATE ---
              console.log(`[Work24 Deletion] Querying all existing Work24 jobs to determine deletion scope...`);
              const existingJobsSnapshot = await db.collection("jobs")
                .where("site", "==", "work24")
                .get();

              // Filter existing jobs to only those within our search/deletion scope
              const existingInScopeDocs = existingJobsSnapshot.docs.filter(doc => {
                const data = doc.data();
                return data.searchScope === "linkmate" || isLocationInLinkmateScope(data.location || data.address || "");
              });

              const existingJobsCount = existingInScopeDocs.length;
              console.log(`- Total existing jobs matching LINKMATE scope: ${existingJobsCount}`);

              const candidates: { docId: string; wantedAuthNo: string; detailUrl: string }[] = [];
              existingInScopeDocs.forEach(doc => {
                const data = doc.data();
                if (data.wantedAuthNo && !crawledAuthNos.includes(data.wantedAuthNo)) {
                  candidates.push({
                    docId: doc.id,
                    wantedAuthNo: data.wantedAuthNo,
                    detailUrl: data.detailUrl || ""
                  });
                }
              });

              console.log(`- Found ${candidates.length} candidate(s) for deletion after comparison.`);

              const verifiedCandidates: { wantedAuthNo: string; docId: string }[] = [];
              let activeCount = 0;
              let closedCount = 0;
              let notFoundCount = 0;
              let unknownCount = 0;

              if (candidates.length > 0) {
                console.log(`[Work24 Deletion] Verifying ${candidates.length} candidate(s)...`);
                const BATCH_SIZE = 5;
                for (let i = 0; i < candidates.length; i += BATCH_SIZE) {
                  const batchCandidates = candidates.slice(i, i + BATCH_SIZE);
                  await Promise.all(batchCandidates.map(async (cand) => {
                    const { docId, wantedAuthNo, detailUrl } = cand;
                    try {
                      const verifyUrl = detailUrl && detailUrl.includes('empDetailAuthView.do')
                        ? (detailUrl.startsWith('http') ? detailUrl : `https://www.work24.go.kr${detailUrl}`)
                        : `https://www.work24.go.kr/wk/a/b/1500/empDetailAuthView.do?wantedAuthNo=${wantedAuthNo}&infoTypeCd=VALIDATION&infoTypeGroup=tb_workinfoworknet`;

                      const vRes = await axios.get(verifyUrl, { 
                        headers: { "User-Agent": "Mozilla/5.0" }, 
                        timeout: 5000, 
                        validateStatus: () => true 
                      });
                      
                      const html = vRes.data || '';
                      let state: 'ACTIVE' | 'CLOSED' | 'NOT_FOUND' | 'UNKNOWN' = 'UNKNOWN';

                      const isNotFound = vRes.status === 404 || 
                        html.includes('구인정보를 확인할 수 없습니다') || 
                        html.includes('존재하지 않는 공고') || 
                        html.includes('존재하지 않는 구인공고') || 
                        html.includes('존재하지 않는 채용정보') || 
                        html.includes('삭제된 공고') || 
                        html.includes('삭제된 구인') || 
                        html.includes('삭제된 채용');

                      const isUnknownError = vRes.status !== 200 || 
                        html.includes('<title>로그인') ||
                        html.includes('id="userId"') ||
                        html.includes('시스템 점검') || 
                        html.includes('서비스 점검') || 
                        html.includes('오류가 발생') || 
                        html.includes('일시적인 오류') || 
                        html.includes('접속자가 많아') ||
                        html.includes('시스템 작업') ||
                        html.includes('점검 중');

                      const $ = cheerio.load(html);
                      $('script, style').remove();
                      const cleanText = $('body').text() || $.text();

                      const isClosedText = 
                        cleanText.includes('마감된 채용정보') || 
                        cleanText.includes('마감된 구인정보') || 
                        cleanText.includes('종료된 채용정보') || 
                        cleanText.includes('종료된 구인정보') || 
                        cleanText.includes('이미 마감된') || 
                        cleanText.includes('마감되었습니다') || 
                        cleanText.includes('채용이 마감') || 
                        cleanText.includes('접수가 마감');

                      const closedRegex = /(?<!등록\s*|공고\s*)(접수|채용|모집|지원)\s*마감(?!일|시|공고|시간|정보|기한|자)/;
                      const isClosed = isClosedText || closedRegex.test(cleanText);

                      const hasAuthNo = html.includes(wantedAuthNo);
                      const hasCoreKeywords = cleanText.includes('모집') || cleanText.includes('근무') || cleanText.includes('임금') || cleanText.includes('직종');
                      const isActive = hasAuthNo && hasCoreKeywords;

                      if (isNotFound) {
                        state = 'NOT_FOUND';
                      } else if (isUnknownError) {
                        state = 'UNKNOWN';
                      } else if (isClosed) {
                        state = 'CLOSED';
                      } else if (isActive) {
                        state = 'ACTIVE';
                      } else {
                        state = 'UNKNOWN';
                      }

                      if (state === 'ACTIVE') {
                        activeCount++;
                      } else if (state === 'CLOSED') {
                        closedCount++;
                        verifiedCandidates.push({ wantedAuthNo, docId });
                      } else if (state === 'NOT_FOUND') {
                        notFoundCount++;
                        verifiedCandidates.push({ wantedAuthNo, docId });
                      } else {
                        unknownCount++;
                      }
                    } catch (err) {
                      unknownCount++;
                    }
                  }));
                }
              }

              // Deletion safety controls
              const errorRatio = candidates.length > 0 ? (unknownCount / candidates.length) : 0;
              const isAbnormalErrors = candidates.length > 0 && errorRatio >= 0.3;
              const isSafeguardTriggered = existingJobsCount > 0 && (verifiedCandidates.length / existingJobsCount) >= 0.2; // 20% limit

              let actualDeletedCount = 0;
              let safeguardTriggeredStr = "아니오";

              if (isAbnormalErrors) {
                safeguardTriggeredStr = `예 (상세검증 오류 비율 ${(errorRatio * 100).toFixed(1)}%로 30% 초과 차단)`;
                console.warn(`[Work24 Deletion] WARNING: 상세 검증 오류 비율이 30% 이상입니다. 안전을 위해 삭제 프로세스를 중단합니다.`);
              } else if (isSafeguardTriggered) {
                safeguardTriggeredStr = `예 (삭제 대상 비율 ${(verifiedCandidates.length / existingJobsCount * 100).toFixed(1)}%로 20% 초과 차단)`;
                console.warn(`[Work24 Deletion] WARNING: 삭제 후보 비율이 20% 이상입니다. 대량 삭제 방지 시스템이 가동되어 삭제를 완전 중단합니다.`);
              } else {
                if (verifiedCandidates.length > 0) {
                  const deleteBatch = db.batch();
                  verifiedCandidates.forEach((cand) => {
                    const docRef = db.collection("jobs").doc(cand.docId);
                    deleteBatch.delete(docRef);
                  });
                  await deleteBatch.commit();
                  actualDeletedCount = verifiedCandidates.length;
                  console.log(`[Work24 Deletion] Successfully deleted ${actualDeletedCount} closed/not-found scoped jobs.`);
                }
              }

              console.log(`[Work24 Deletion] === Final Verification & Scoped Deletion Report ===`);
              console.log(`- 기존 LINKMATE 범위 공고 수: ${existingJobsCount}`);
              console.log(`- 수집 공고 수: ${uniqueScrapedJobs.length}`);
              console.log(`- 삭제 후보 수: ${candidates.length}`);
              console.log(`- CLOSED 수: ${closedCount}`);
              console.log(`- NOT_FOUND 수: ${notFoundCount}`);
              console.log(`- UNKNOWN 수: ${unknownCount}`);
              console.log(`- 실제 삭제 수: ${actualDeletedCount}`);
              console.log(`- 안전장치 가동 여부: ${safeguardTriggeredStr}`);
              console.log(`===================================================================`);
            }

            // Return freshly populated firestore jobs
            const freshSnapshot = await db.collection("jobs")
              .where("site", "==", "work24")
              .orderBy("createdAt", "desc")
              .get();
            const freshList = freshSnapshot.docs.map((doc: any) => doc.data());
            return { source: "firestore", data: freshList };

          } catch (crawlErr: any) {
            console.error("!!! Live crawl & sync process failed !!!", crawlErr.message || crawlErr);
            return { source: "error", data: [] };
          }
        }
      };

      const [w24Res, komateRes, workonRes] = await Promise.allSettled([
        fetchWork24(),
        axios.get(komateUrl, { headers: { "User-Agent": "Mozilla/5.0" }, timeout: 12000 }),
        axios.get(workonUrl, { headers: { "User-Agent": "Mozilla/5.0" }, timeout: 12000 })
      ]);

      if (w24Res.status === 'fulfilled' && w24Res.value) {
        const { source, data } = w24Res.value;
        if (source === "firestore" && Array.isArray(data)) {
          // Paginate in memory based on `page` (10 items per page)
          const limit = 10;
          const start = (Number(page) - 1) * limit;
          const pageW24Jobs = data.slice(start, start + limit);
          
          pageW24Jobs.forEach((dataItem: any) => {
            const company = dataItem.company || "";
            const title = dataItem.title || "";
            const link = dataItem.detailUrl || "";
            if (company && title && link) {
              const regionGroup = dataItem.regionGroup;
              let regionGroupName = dataItem.regionGroupName;
              if (!regionGroupName && regionGroup) {
                const rg = Number(regionGroup);
                if (rg === 1) regionGroupName = "인천·경기·충북·충남";
                else if (rg === 2) regionGroupName = "전남·전북";
                else if (rg === 3) regionGroupName = "경북·전북";
                else if (rg === 4) regionGroupName = "경북·경남";
              }
              jobs.push({
                link,
                company,
                title,
                imageUrl: "",
                tags: ["고용24", ...(dataItem.visa || []), dataItem.location ? dataItem.location.split(" ")[0] : "외국인"].filter(Boolean),
                source: "work24",
                regionGroup,
                regionGroupName
              });
            }
          });
          if (data.length > start + limit) {
            hasNextPage = true;
          }
        }
      }

      if (komateRes && komateRes.status === 'fulfilled' && komateRes.value) {
        const html = komateRes.value.data;
        const regex = /\\"recruitNo\\":(\d+),\\"recruitTitleName\\":\\"(.*?)\\",\\"companyName\\":\\"(.*?)\\".*?\\"recruitAddress\\":\\"(.*?)\\".*?\\"recruitVisa\\":\\"(.*?)\\"/g;
        const matches = [...html.matchAll(regex)];
        
        matches.forEach(m => {
          jobs.push({
            link: "https://komate.saramin.co.kr/recruits/" + m[1],
            company: m[3],
            title: m[2],
            imageUrl: "",
            tags: ["KoMate", m[4], m[5]],
            source: "komate"
          });
        });
      }

      if (workonRes.status === 'fulfilled') {
        const $won = cheerio.load(workonRes.value.data);
        $won('.job-list-item').each((i, el) => {
           const link = $won(el).find('a.job-list-link').attr('href');
           const fullLink = link ? (link.startsWith('http') ? link : `https://workon.net${link}`) : '';
           
           const company = $won(el).find('.company-name-ko').text().trim();
           const title = $won(el).find('.company-sub-info').text().trim();
           
           let imageUrl = $won(el).find('.logo-image').attr('src');
           if (imageUrl && !imageUrl.startsWith('http')) imageUrl = `https://workon.net${imageUrl}`;
           
           const tags: string[] = [];
           $won(el).find('.job-tag').each((_, t) => {
             tags.push($won(t).text().trim());
           });
           
           if (company && title) {
              jobs.push({ link: fullLink, company, title, imageUrl: imageUrl || '', tags, source: 'workon' });
           }
        });
        if ($won('.pagination .page-item a[aria-label="Next"]').length > 0) {
           hasNextPage = true;
        }
      }

      // Basic interleave sort
      const jpJobs = jobs.filter(j => j.source === 'jobploy');
      const w24Jobs = jobs.filter(j => j.source === 'work24');
      const komateJobs = jobs.filter(j => j.source === 'komate');
      const workonJobs = jobs.filter(j => j.source === 'workon');
      const mixed = [];
      const maxLength = Math.max(jpJobs.length, w24Jobs.length, komateJobs.length, workonJobs.length);
      for (let i = 0; i < maxLength; i++) {
        if (jpJobs[i]) mixed.push(jpJobs[i]);
        if (w24Jobs[i]) mixed.push(w24Jobs[i]);
        if (komateJobs[i]) mixed.push(komateJobs[i]);
        if (workonJobs[i]) mixed.push(workonJobs[i]);
      }
      jobs = mixed;

    } else {
      const response = await axios.get(`${baseUrl}?${urlParams.toString()}`, {
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
        },
        timeout: 8000
      });
      const $ = cheerio.load(response.data);
      $(".recruit-list .item").each((i, el) => {
        const link = $(el).find("a.item_link").attr("href");
        const company = $(el).find(".top_line .text-info").text().trim();
        const title = $(el).find(".recruit_title .title").text().trim();
        
        const style = $(el).find(".img_box .square").attr("style") || "";
        let imageUrl = "";
        const urlMatch = style.match(/url\(([^)]+)\)/);
        if (urlMatch && urlMatch[1]) {
          imageUrl = urlMatch[1].replace(/['"]/g, '');
        }
        
        const tags: string[] = [];
        $(el).find(".tags .tag").each((_, tagEl) => {
          let text = $(tagEl).text().trim().replace(/\s+/g, " ");
          if (text && !$(tagEl).find("svg").length) { // ignore the svg only tags
            tags.push(text);
          }
        });
        if (company && title) {
          jobs.push({ link, company, title, imageUrl, tags, source: 'jobploy' });
        }
      });
      hasNextPage = $('.pagination .page-item a[rel="next"]').length > 0 || $('.pagination .page-item:last-child:not(.disabled)').length > 0;
    }
    
    const result = { jobs, hasNextPage };
    jobsCache.set(cacheKey, { data: result, timestamp: Date.now() });
    
    res.json(result);
  } catch (error) {
    console.error("Failed to fetch jobs:", error);
    res.status(500).json({ error: "Failed to fetch jobs" });
  }
});

app.get("/api/hikorea-notices", async (req, res) => {
  const forceRefresh = req.query.force === 'true';
  const { year, month, date, day, hour } = getKSTDateComponents();
  const isWorkingHour = hour >= 9 && hour <= 17;
  const isWeekend = day === 0 || day === 6;
  const isHoliday = isKoreanPublicHoliday(year, month, date);
  const shouldSkipFetch = isWeekend || isHoliday;
  
  const CACHE_DURATION = 1000 * 60 * 60; // 1 hour
  const STALE_DURATION = 1000 * 60 * 60 * 24; // 24 hours
  let cacheNeedsUpdate = cachedHikoreaNotices.length === 0 || 
    (Date.now() - lastHikoreaFetchTime > STALE_DURATION) ||
    (isWorkingHour && !shouldSkipFetch && (Date.now() - lastHikoreaFetchTime > CACHE_DURATION));

  if (forceRefresh) cacheNeedsUpdate = true;

  if (cacheNeedsUpdate && !isFetchingHikorea) {
    isFetchingHikorea = true;
    if (forceRefresh || cachedHikoreaNotices.length === 0) {
      await fetchHikoreaNotices();
      isFetchingHikorea = false;
    } else {
      fetchHikoreaNotices().finally(() => {
        isFetchingHikorea = false;
      });
    }
  } else if (cacheNeedsUpdate && isFetchingHikorea) {
    let waitTime = 0;
    while (isFetchingHikorea && waitTime < 15000) { // wait max 15s
        await new Promise(r => setTimeout(r, 1000));
        waitTime += 1000;
        if (!forceRefresh && cachedHikoreaNotices.length > 0) break;
    }
  }

  if (cachedHikoreaNotices.length > 0) {
    res.json({
        notices: cachedHikoreaNotices,
        manuals: cachedHikoreaManuals,
        lastFetchTime: lastHikoreaFetchTime
    });
  } else {
    res.json({
      notices: [{
        isNotice: true,
        title: "하이코리아 공지사항을 불러오는 중이거나 일시적으로 지연되고 있습니다.",
        date: new Date().toISOString().split('T')[0],
        link: "https://www.hikorea.go.kr/board/BoardListR.pt?BBS_SEQ=1&BBS_GB_CD=1"
      }],
      manuals: []
    });
  }
});

// Pre-fetch jobs periodically to improve loading speed
if (process.env.NODE_ENV !== "production" || !process.env.VERCEL) {
  cron.schedule('*/5 * * * *', async () => {
    try {
      console.log("Pre-fetching jobs to update cache...");
      const types = ['visa', 'e74r'];
      for (const type of types) {
        const urlParams = new URLSearchParams({ page: '1', type });
        await axios.get(`http://127.0.0.1:${PORT}/api/jobs?${urlParams.toString()}`).catch(() => {});
      }
      console.log("Pre-fetching complete.");
    } catch (e) {
      console.error("Cron fetch error:", e);
    }
  });
}

// Helper endpoints for Google Drive Setup & authorization
app.get("/api/auth/google", (req, res) => {
  const clientId = cleanEnv(process.env.ADMIN_GOOGLE_CLIENT_ID);
  const clientSecret = cleanEnv(process.env.ADMIN_GOOGLE_CLIENT_SECRET);
  
  if (!clientId || !clientSecret) {
    return res.status(400).send(`
      <html>
        <head>
          <title>Google Drive Connect Error</title>
          <style>
            body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; padding: 40px; background: #f9fafb; color: #111827; }
            .card { max-width: 600px; margin: 0 auto; background: white; padding: 32px; border-radius: 12px; box-shadow: 0 4px 6px rgba(0,0,0,0.05); border: 1px solid #e5e7eb; }
            h1 { color: #dc2626; font-size: 24px; margin-top: 0; }
            p { line-height: 1.6; color: #4b5563; }
            code { background: #f3f4f6; padding: 2px 6px; border-radius: 4px; font-family: monospace; font-size: 14px; }
          </style>
        </head>
        <body>
          <div class="card">
            <h1>환경 변수 설정이 필요합니다</h1>
            <p>Google OAuth 인증을 진행하려면 먼저 AI Studio 설정에서 다음 두 환경 변수를 설정해주셔야 합니다:</p>
            <ul style="line-height: 1.8;">
              <li><code>ADMIN_GOOGLE_CLIENT_ID</code></li>
              <li><code>ADMIN_GOOGLE_CLIENT_SECRET</code></li>
            </ul>
            <p>환경 변수를 설정한 후 이 페이지를 새로고침해주세요.</p>
          </div>
        </body>
      </html>
    `);
  }

  const appUrl = (process.env.APP_URL || `${req.protocol}://${req.get("host")}`).replace(/\/$/, "");
  const redirectUri = `${appUrl}/api/auth/google/callback`;

  const oauth2Client = new google.auth.OAuth2(
    clientId,
    clientSecret,
    redirectUri
  );

  const authUrl = oauth2Client.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    scope: [
      "https://www.googleapis.com/auth/drive",
      "https://www.googleapis.com/auth/drive.file",
      "https://www.googleapis.com/auth/drive.readonly",
      "https://www.googleapis.com/auth/drive.metadata.readonly"
    ],
  });

  res.redirect(authUrl);
});

app.get("/api/auth/google/callback", async (req, res) => {
  const code = req.query.code as string;
  const error = req.query.error as string;

  if (error) {
    return res.status(400).send(`OAuth Error: ${error}`);
  }

  const clientId = cleanEnv(process.env.ADMIN_GOOGLE_CLIENT_ID);
  const clientSecret = cleanEnv(process.env.ADMIN_GOOGLE_CLIENT_SECRET);

  if (!clientId || !clientSecret) {
    return res.status(400).send("Client credentials missing");
  }

  const appUrl = (process.env.APP_URL || `${req.protocol}://${req.get("host")}`).replace(/\/$/, "");
  const redirectUri = `${appUrl}/api/auth/google/callback`;

  const oauth2Client = new google.auth.OAuth2(
    clientId,
    clientSecret,
    redirectUri
  );

  try {
    const { tokens } = await oauth2Client.getToken(code);
    const refreshToken = tokens.refresh_token;

    if (!refreshToken) {
      return res.status(400).send(`
        <html>
          <head>
            <title>Refresh Token 발급 실패</title>
            <style>
              body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; padding: 40px; background: #f9fafb; color: #111827; }
              .card { max-width: 600px; margin: 0 auto; background: white; padding: 32px; border-radius: 12px; box-shadow: 0 4px 6px rgba(0,0,0,0.05); border: 1px solid #e5e7eb; }
              h1 { color: #dc2626; font-size: 24px; margin-top: 0; }
              p { line-height: 1.6; color: #4b5563; }
              .btn { display: inline-block; background: #2563eb; color: white; padding: 10px 20px; border-radius: 6px; text-decoration: none; font-weight: 500; margin-top: 16px; }
            </style>
          </head>
          <body>
            <div class="card">
              <h1>리프레시 토큰(Refresh Token)이 수신되지 않았습니다</h1>
              <p>이전에 이미 앱에 권한을 부여한 경우 Google에서 리프레시 토큰을 다시 제공하지 않을 수 있습니다.</p>
              <p>해결 방법: <a href="https://myaccount.google.com/connections" target="_blank">Google 계정 연결 관리</a> 페이지로 이동하여 이 앱의 권한(앱 이름 또는 프로젝트 이름)을 완전히 <b>삭제(액세스 권한 정리)</b>하신 후, 아래 버튼을 눌러 처음부터 동의 화면을 다시 진행해 주세요.</p>
              <a href="/api/auth/google" class="btn">구글 로그인 다시 시도하기</a>
            </div>
          </body>
        </html>
      `);
    }

    res.send(`
      <html>
        <head>
          <title>Google Drive 연동 성공!</title>
          <style>
            body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; padding: 40px; background: #f9fafb; color: #111827; }
            .card { max-width: 650px; margin: 0 auto; background: white; padding: 32px; border-radius: 12px; box-shadow: 0 4px 6px rgba(0,0,0,0.05); border: 1px solid #e5e7eb; }
            h1 { color: #059669; font-size: 24px; margin-top: 0; }
            p { line-height: 1.6; color: #4b5563; }
            .token-box { background: #f3f4f6; padding: 16px; border-radius: 8px; border: 1px solid #e5e7eb; font-family: monospace; font-size: 14px; word-break: break-all; margin: 20px 0; user-select: all; }
            .alert-box { background: #eff6ff; border-left: 4px solid #2563eb; padding: 16px; margin: 20px 0; border-radius: 0 8px 8px 0; }
            .alert-title { font-weight: bold; color: #1e40af; margin-bottom: 4px; }
            .alert-content { color: #1e3a8a; font-size: 14px; }
            .footer-text { font-size: 13px; color: #9ca3af; margin-top: 30px; border-top: 1px solid #f3f4f6; padding-top: 15px; }
          </style>
        </head>
        <body>
          <div class="card">
            <h1>🎉 Google Drive 인증 완료!</h1>
            <p>성공적으로 Google 계정 인증에 성공하였습니다. 아래의 <b>Refresh Token</b>을 복사하여 AI Studio의 환경 변수에 등록해 주세요.</p>
            
            <div class="alert-box">
              <div class="alert-title">복사할 토큰 (Refresh Token)</div>
              <div class="token-box">${refreshToken}</div>
            </div>

            <p><b>다음 단계를 완료하세요:</b></p>
            <ol style="line-height: 1.8; color: #4b5563;">
              <li>위 상자 안의 <b>토큰을 전체 복사</b>합니다.</li>
              <li>AI Studio의 <b>Secrets / Environment Variables</b> 관리 패널로 이동합니다.</li>
              <li>새로운 변수로 <code>ADMIN_GOOGLE_REFRESH_TOKEN</code>을(를) 만들고, 복사한 토큰을 값으로 입력합니다.</li>
              <li>환경 변수를 저장하면, 이제 앱이 회원님의 Google Drive와 완전히 연동됩니다!</li>
            </ol>
            
            <p class="footer-text">안전을 위해 이 토큰은 다른 사람에게 절대 공유하지 마세요.</p>
          </div>
        </body>
      </html>
    `);
  } catch (err: any) {
    console.error("Failed to exchange code for token:", err);
    res.status(500).send(`토큰 교환 실패: ${err.message || err}`);
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*all", (req, res, next) => {
      if (req.path.startsWith("/api/") || req.path.startsWith("/font/") || req.path.startsWith("/contract/") || req.path.startsWith("/assets/")) { return next(); }

      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

if (process.env.NODE_ENV !== "production" || !process.env.VERCEL) {
  startServer();
}

export const appHandler = app;
export default app;

