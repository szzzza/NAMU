import "dotenv/config";
import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import multer from "multer";
import { google } from "googleapis";
import { GoogleGenAI } from "@google/genai";
import { Readable } from "stream";
import axios from "axios";
import fs from "fs";
import * as cheerio from "cheerio";
import { getAdminDb, getAdminAuth, getAdminStorage } from "./server/firebaseAdmin.ts";
import { buildCustomerFolderName, buildJobSeekerFolderName } from "./server/driveFolderNameUtils.ts";
import {
  executeGoogleDriveOcr,
  validateFileFormatAndSize,
} from "./server/services/documentOcrService.ts";
import {
  processMultiEngineOcr,
  OcrEngineMode,
} from "./server/services/multiEngineOcrService.ts";
import { GEMINI_OCR_MODEL } from "./server/ocrConfig.ts";
import driveChangesToolsHandler from "./api/drive-changes-tools.ts";
import driveChangesSyncHandler from "./api/drive-changes-sync.ts";
import driveActionHandler from "./api/drive-action.ts";
import ensureFolderHandler from "./api/ensure-folder.ts";
import ocrHandler from "./api/ocr.ts";
import hikoreaNoticesHandler from "./api/hikorea-notices.ts";
import claimStaffProfileHandler from "./api/auth/claim-staff-profile.ts";
import entitySyncHandler from "./api/entity-sync.ts";
import dns from "dns/promises";
import net from "net";
import { verifyStaffRequest, requireStaffRole, sendStaffAuthError } from "./server/auth/verifyStaffRequest.ts";
import { loadServerPermissionContext, canServer, getServerMenuScope, requireAnyPermission } from "./server/auth/permissionEvaluator.ts";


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

// Centralized fail-closed staff authentication for /api/* routes.
// Only health, public client config, customer signature token endpoints (strictly validated inside
// driveActionHandler), and cron-capable drive-changes-sync (validated via CRON_SECRET or staff token)
// bypass this middleware.
app.use("/api", async (req, res, next) => {
  if (req.method === "OPTIONS") {
    return next();
  }

  const reqPath = (req.path || "").replace(/\/+$/, "") || "/";
  if (reqPath === "/health" || reqPath === "/config") {
    return next();
  }

  // drive-changes-sync performs its own timing-safe CRON_SECRET or verified staff ID token check
  if (reqPath === "/drive-changes-sync") {
    return next();
  }

  // First-login staff claim endpoint performs its own strict Firebase ID token + email_verified check
  if (reqPath === "/auth/claim-staff-profile") {
    return next();
  }

  // Public customer signature endpoints ONLY: strictly scoped to valid unexpired signature token
  if (reqPath === "/drive-action") {
    const rawAction =
      (typeof req.body?.action === "string" ? req.body.action : "") ||
      (typeof req.query?.action === "string" ? req.query.action : "");
    const normalizedAction = rawAction.trim().toUpperCase();
    if (normalizedAction === "GET_SIGNATURE_TOKEN" || normalizedAction === "SUBMIT_SIGNATURE") {
      return next();
    }
  }

  // One-time browser OAuth setup flow: require explicit env flag in production
  if (reqPath === "/auth/google" || reqPath === "/auth/google/callback") {
    if (process.env.NODE_ENV === "production" && process.env.ALLOW_DRIVE_OAUTH_SETUP !== "true") {
      return res.status(403).json({
        success: false,
        code: "FORBIDDEN",
        error: "OAuth 설정 경로가 비활성화되어 있습니다.",
      });
    }
    return next();
  }

  const authResult = await verifyStaffRequest(req);
  if (!authResult.ok) {
    sendStaffAuthError(res, authResult);
    return;
  }

  (req as any).staffAuth = authResult;
  next();
});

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

  let geminiClient: GoogleGenAI | null = null;
  function getGeminiClient(): GoogleGenAI | null {
    if (!geminiClient && process.env.GEMINI_API_KEY) {
      geminiClient = new GoogleGenAI({
        apiKey: process.env.GEMINI_API_KEY,
        httpOptions: {
          headers: {
            "User-Agent": "aistudio-build",
          },
        },
      });
    }
    return geminiClient;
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
      console.warn(`[server] Warning checking folderId ${folderId}:`, err?.message || err);
      return false;
    }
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

        // Ensure anyone with the link can view without Google Drive permission prompts
        if (folderId) {
          try {
            await drive.permissions.create({
              fileId: folderId,
              requestBody: { role: "reader", type: "anyone" },
            });
          } catch (e) {}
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

  function resolveDriveClient(req: express.Request) {
    const customGoogleToken = req.headers["x-google-access-token"] as string | undefined;
    if (customGoogleToken) {
      const authClient = new google.auth.OAuth2();
      authClient.setCredentials({ access_token: customGoogleToken });
      return google.drive({ version: "v3", auth: authClient });
    }

    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith("Bearer ya29.")) {
      const token = authHeader.split("Bearer ")[1];
      const authClient = new google.auth.OAuth2();
      authClient.setCredentials({ access_token: token });
      return google.drive({ version: "v3", auth: authClient });
    }

    try {
      const adminClient = getOAuth2Client();
      return google.drive({ version: "v3", auth: adminClient });
    } catch (e) {
      return null;
    }
  }

  // --- Google Drive Document OCR Endpoint ---
  app.post("/api/document-ocr", upload.single("file"), async (req, res) => {
    const tempFilePath: string | null = req.file?.path || null;

    try {
      // 1. Staff authentication is enforced by /api middleware; verify directly as defense-in-depth
      const staffAuth = (req as any).staffAuth || (await verifyStaffRequest(req));
      if (!staffAuth?.ok) {
        sendStaffAuthError(res, staffAuth);
        return;
      }

      // 2. Resolve Drive Client
      const driveClient = resolveDriveClient(req);
      if (!driveClient) {
        return res.status(403).json({
          status: "error",
          code: "DRIVE_OCR_FAILED",
          message: "Google Drive 연동 권한이 필요합니다. 다시 로그인하거나 권한을 허용해주세요.",
        });
      }

      // 3. Extract & Validate file (from multipart upload or Firebase Storage path)
      let streamOrBuffer: Readable | Buffer | null = null;
      let mimeType = "";
      let fileSize = 0;
      let originalName = "";

      if (req.file) {
        mimeType = req.file.mimetype;
        fileSize = req.file.size;
        originalName = req.file.originalname;
        streamOrBuffer = fs.createReadStream(req.file.path);
      } else if (req.body.storagePath) {
        try {
          const storageBucket = getAdminStorage();
          const fileRef = storageBucket.file(req.body.storagePath);
          const [metadata] = await fileRef.getMetadata();
          const [downloadedBuffer] = await fileRef.download();
          mimeType = metadata.contentType || "application/octet-stream";
          fileSize = downloadedBuffer.length;
          originalName = path.basename(req.body.storagePath);
          streamOrBuffer = downloadedBuffer;
        } catch (storageErr) {
          return res.status(400).json({
            status: "error",
            code: "DRIVE_OCR_FAILED",
            message: "저장소에서 파일을 불러올 수 없습니다.",
          });
        }
      }

      if (!streamOrBuffer) {
        return res.status(400).json({
          status: "error",
          code: "DRIVE_OCR_FAILED",
          message: "인식할 문서 파일이 제공되지 않았습니다.",
        });
      }

      const validation = validateFileFormatAndSize(mimeType, fileSize, originalName);
      if (!validation.isValid) {
        return res.status(400).json({
          status: "error",
          code: "DRIVE_OCR_FAILED",
          message: validation.errorReason || "지원하지 않는 파일 형식이거나 10MB를 초과했습니다. (JPG, PNG, PDF 지원)",
        });
      }

      // 4. Perform Drive OCR
      const extractedText = await executeGoogleDriveOcr(
        driveClient,
        streamOrBuffer,
        validation.normalizedMimeType
      );

      return res.json({
        status: "ok",
        text: extractedText,
      });
    } catch (err: any) {
      console.error(
        "[Document OCR] Error status code:",
        err?.code || err?.status || err?.response?.status || "UNKNOWN"
      );
      return res.status(500).json({
        status: "error",
        code: "DRIVE_OCR_FAILED",
        message: "문서를 인식하지 못했습니다. 잠시 후 다시 시도해주세요.",
      });
    } finally {
      if (tempFilePath && fs.existsSync(tempFilePath)) {
        try {
          fs.unlinkSync(tempFilePath);
        } catch (e) {}
      }
    }
  });

  function extractHttpStatus(err: any): number {
    if (typeof err?.status === "number") return err.status;
    if (typeof err?.statusCode === "number") return err.statusCode;
    if (typeof err?.code === "number") return err.code;
    if (typeof err?.error?.code === "number") return err.error.code;

    const msg = String(err?.message || err || "");
    try {
      const jsonMatch = msg.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]);
        if (typeof parsed?.error?.code === "number") return parsed.error.code;
        if (parsed?.error?.status === "UNAVAILABLE") return 503;
        if (parsed?.error?.status === "RESOURCE_EXHAUSTED") return 429;
      }
    } catch {}

    if (msg.includes("503") || msg.includes("UNAVAILABLE") || msg.includes("high demand") || msg.includes("overloaded")) {
      return 503;
    }
    if (msg.includes("429") || msg.includes("RESOURCE_EXHAUSTED") || msg.includes("quota") || msg.includes("rate limit") || msg.includes("Too Many Requests")) {
      return 429;
    }
    const match = msg.match(/\b([45]\d{2})\b/);
    if (match) {
      return parseInt(match[1], 10);
    }
    return 500;
  }

  // --- AI Vision OCR (Gemini Flash-Lite) for Field Recognition & Handwriting ---
  app.post("/api/ocr/recognize-region", async (req, res) => {
    const authResult = await verifyStaffRequest(req);
    if (!authResult.ok) return sendStaffAuthError(res, authResult);

    try {
      const { imageBase64, fieldKey, fieldLabel, fieldType, recognitionMode, choiceOptions } = req.body;
      if (!imageBase64) {
        return res.status(400).json({ error: "Missing imageBase64" });
      }

      const ai = getGeminiClient();
      if (!ai) {
        return res.status(503).json({ error: "GEMINI_API_KEY is not configured on server." });
      }

      // Clean base64 header if present
      const cleanBase64 = imageBase64.replace(/^data:image\/[a-zA-Z]+;base64,/, "");

      const isChoiceMode = recognitionMode === "choice" || fieldType === "choice" || fieldType === "checkbox";
      const optionsText = Array.isArray(choiceOptions) && choiceOptions.length > 0 ? choiceOptions.join(", ") : "";

      let prompt = "";
      if (isChoiceMode) {
        prompt = `이 이미지는 한국 행정/비자 서식 및 구직자 체크리스트의 [${fieldLabel || fieldKey}] 항목에서 크롭한 영역 이미지입니다.
이 항목은 [선택/체크/마킹 인식] 모드입니다.
${optionsText ? `선택 가능한 옵션 목록: [${optionsText}]` : ""}

[인식 지침]
1. 이미지 내의 체크박스(V, X 마킹, 색칠, 칠해진 네모), 동그라미(O), 밑줄, 펜 마킹을 정밀하게 분석하세요.
2. 선택/체크/동그라미 표시된 옵션의 정확한 텍스트를 반환하세요.
3. 여러 개가 선택/체크되어 있는 경우(예: 휴일에서 '일요일'과 '공휴일 (유급)' 등): 선택된 항목들을 쉼표(,)나 괄호 형식으로 연결하여 모두 반환하세요 (예: '일요일, 공휴일(유급)').
4. 예시:
   - '남' / '여' 중 동그라미나 체크된 항목 -> '남' 또는 '여'
   - '결혼' / '미혼' 앞 체크박스 중 체크된 항목 -> '결혼' 또는 '미혼' (동반가족 추가 손글씨 메모가 있다면 '결혼 (배우자 1, 자녀 1)' 형태로 포함)
   - '휴일' 항목 -> '일요일, 공휴일 (유급)' 또는 체크된 요일/항목들
   - '기타'에 손글씨 메모가 있으면 -> '기타 (메모내용)'
   - '유' / '무' 앞 체크박스 -> '유' 또는 '무'
   - '상' / '중' / '하' -> 체크된 등급
5. 아무런 표시나 마킹이 없는 완전한 공란일 경우 빈 문자열 "" 만 반환하세요.
6. 설명, 따옴표, 주석 없이 판별된 결과 텍스트만 한 줄로 출력하세요.`;
      } else {
        prompt = `이 이미지는 한국 행정/비자 서식 및 구직자 체크리스트의 [${fieldLabel || fieldKey}] 항목에서 크롭한 영역 이미지입니다.
이 항목은 [텍스트 / 손글씨 판독] 모드입니다.
이미지 내의 텍스트(손글씨, 볼펜 자국, 숫자, 인쇄체)를 정확히 판독하여 다른 설명 없이 오직 판독된 텍스트만 한 줄로 반환해주세요.
- 항목명: ${fieldLabel || fieldKey} (필드 유형: ${fieldType || "text"})
- 신장/키 항목: '164 cm' 또는 '164' 처럼 손글씨 3자리 숫자를 빠짐없이 정확히 판독하세요.
- 체중/몸무게 항목: '76 kg' 또는 '76' 처럼 손글씨 2~3자리 숫자를 정확히 판독하세요.
- 날짜 항목인 경우: 손글씨 숫자(예: 2026.08.19 또는 2026-08-19 등)를 읽고 YYYY-MM-DD 또는 YYYY.MM.DD 형식으로 반환하세요.
- 손글씨 숫자 필드(주민번호, 전화번호, 금액 등): 손글씨 숫자를 정확하게 판독하세요.
- 글씨가 전혀 없는 빈칸이면 빈 문자열 "" 만 반환하세요.
- 마크다운 따옴표(\`\`\`), 주석, 접두사 없이 인식된 값만 출력하세요.`;
      }

      const modelName = GEMINI_OCR_MODEL;
      let extractedText = "";
      let usedModel = modelName;
      let lastErr: any = null;
      let callSucceeded = false;
      const RETRY_DELAYS = [2000, 5000, 10000];
      const MAX_ADDITIONAL_RETRIES = 3;

      let attempt = 0;
      while (attempt <= MAX_ADDITIONAL_RETRIES) {
        attempt++;
        try {
          const response = await ai.models.generateContent({
            model: modelName,
            contents: [
              {
                role: "user",
                parts: [
                  {
                    inlineData: {
                      mimeType: "image/png",
                      data: cleanBase64,
                    },
                  },
                  {
                    text: prompt,
                  },
                ],
              },
            ],
          });
          extractedText = (response.text || "").trim().replace(/^["'`]|["'`]$/g, "");
          usedModel = modelName;
          callSucceeded = true;
          break;
        } catch (err: any) {
          lastErr = err;
          const status = extractHttpStatus(err);
          console.warn(`attempt: ${attempt}, status: ${status}, model: ${modelName}`);

          if (status >= 400 && status < 500 && status !== 429) {
            break;
          }
          const isRetryable = status === 503 || status === 429;
          if (!isRetryable) {
            break;
          }
          if (attempt <= MAX_ADDITIONAL_RETRIES) {
            const waitMs = RETRY_DELAYS[attempt - 1] ?? 10000;
            await new Promise((resolve) => setTimeout(resolve, waitMs));
            continue;
          }
          break;
        }
      }

      if (!callSucceeded && lastErr) {
        throw lastErr;
      }

      return res.json({
        status: "ok",
        text: extractedText,
        engine: "정밀 인식",
      });
    } catch (err: any) {
      console.error("[Gemini Region OCR] Error:", err);
      return res.status(500).json({
        error: err.message || "정밀 인식에 실패했습니다.",
      });
    }
  });

  // --- AI PDF Blank Field Auto-Placement (Gemini Interactions API, gemini-3.5-flash-lite) ---
  app.post("/api/pdf/auto-place-fields", async (req, res) => {
    const authResult = await verifyStaffRequest(req);
    if (!authResult.ok) return sendStaffAuthError(res, authResult);
    if (!requireStaffRole(res, authResult, ["admin"])) return;

    try {
      const {
        imageBase64,
        mimeType,
        pageIndex,
        pageWidth,
        pageHeight,
        pdfWidth,
        pdfHeight,
        availableBindings,
        allowCustomInputs,
      } = req.body || {};

      if (typeof imageBase64 !== "string" || imageBase64.trim().length < 50) {
        return res.status(400).json({ error: "유효한 PDF 페이지 이미지가 필요합니다." });
      }

      const cleanBase64 = imageBase64
        .trim()
        .replace(/^data:image\/(png|jpeg|jpg);base64,/, "");

      // Limit base64 payload (~9MB decoded image max)
      if (cleanBase64.length > 12 * 1024 * 1024 || !/^[A-Za-z0-9+/=\s]+$/.test(cleanBase64)) {
        return res.status(400).json({ error: "이미지 크기가 너무 크거나 형식이 올바르지 않습니다." });
      }

      const resolvedMimeType =
        mimeType === "image/jpeg" || mimeType === "image/jpg" ? "image/jpeg" : "image/png";

      const resolvedPageIndex = Number(pageIndex);
      if (!Number.isInteger(resolvedPageIndex) || resolvedPageIndex < 0 || resolvedPageIndex > 100) {
        return res.status(400).json({ error: "유효하지 않은 페이지 번호입니다." });
      }

      const w = Number(pdfWidth ?? pageWidth);
      const h = Number(pdfHeight ?? pageHeight);
      if (!Number.isFinite(w) || w <= 0 || !Number.isFinite(h) || h <= 0) {
        return res.status(400).json({ error: "유효하지 않은 PDF 페이지 크기입니다." });
      }

      const rawBindings = Array.isArray(availableBindings) ? availableBindings : [];
      if (rawBindings.length === 0) {
        return res.status(400).json({ error: "매핑 가능한 항목 목록이 비어 있습니다." });
      }

      const sanitizedBindings = rawBindings
        .slice(0, 200)
        .filter((b: any) => b && typeof b.key === "string" && b.key.trim().length > 0)
        .map((b: any) => ({
          key: String(b.key).trim().slice(0, 120),
          labelKo: typeof b.labelKo === "string" ? b.labelKo.trim().slice(0, 80) : "",
          categoryKo: typeof b.categoryKo === "string" ? b.categoryKo.trim().slice(0, 40) : "",
          type:
            b.type === "image" || b.type === "check" ? (b.type as "image" | "check") : ("text" as const),
        }));

      const allowedKeyMap = new Map<string, { labelKo: string; type: "text" | "check" | "image" }>();
      for (const b of sanitizedBindings) {
        allowedKeyMap.set(b.key, { labelKo: b.labelKo, type: b.type });
      }
      const canUseCustom = Boolean(allowCustomInputs);

      const ai = getGeminiClient();
      if (!ai) {
        return res.status(503).json({ error: "서버에 GEMINI_API_KEY가 설정되어 있지 않습니다." });
      }

      const bindingCatalogText = sanitizedBindings
        .map((b) => `- ${b.key} | ${b.labelKo} | ${b.categoryKo} | ${b.type}`)
        .join("\n");

      const customRuleText = canUseCustom
        ? `- 위 목록에 딱 맞는 항목이 없는 빈칸은 bindingKey를 "custom_input"(글자 빈칸) 또는 "custom_check"(체크박스)로 지정하고, labelKo에 서식에 인쇄된 한국어 항목 이름을 짧게 적어주세요.`
        : `- 반드시 위 목록에 존재하는 key만 bindingKey로 사용하세요. 확신이 없거나 애매한 빈칸은 억지로 채우지 말고 생략하거나 confidence를 "low"로 표시하세요.`;

      const prompt = `이 이미지는 한국 행정/출입국/노무 관련 **빈 서식 PDF의 ${resolvedPageIndex + 1}페이지**입니다. (고객 정보는 포함되어 있지 않습니다.)
서식에 인쇄된 라벨을 읽고, 사람이 나중에 글자·체크·서명·도장을 채워 넣어야 할 **실제 입력 빈칸 영역**의 위치와 가장 잘 맞는 항목(bindingKey)을 찾아 JSON으로 반환하세요.

[사용 가능한 항목 목록: key | 한국어명 | 분류 | 유형(text/check/image)]
${bindingCatalogText}

[탐지 및 좌표 규칙]
1. box_2d는 이미지 좌상단 기준 [ymin, xmin, ymax, xmax] 정규화 좌표(0~1000 정수)입니다.
2. 라벨 텍스트가 아니라 **실제로 값/서명/도장/체크를 써넣을 빈칸 내부 영역**만 정확히 감싸세요.
3. 날짜(년/월/일), 이름, 생년월일, 성별 체크박스, 국적, 외국인등록번호, 여권번호, 주소, 연락처(전화번호), 서명/싸인란(customerSignature), 담당 행정사 도장/직인란(assigneeStamp), 금액, 위임/업무 내용 빈칸을 꼼꼼히 찾으세요.
4. 서명란과 인/도장란이 "(서명 또는 인)"처럼 하나로 합쳐져 있는 경우 고객 서명란은 customerSignature, 행정사/수임인/대행자 도장란은 assigneeStamp를 우선 제안하세요.
5. 이미 인쇄되어 있는 고정 문구나 안내문 위에는 배치하지 마세요.
6. ${customRuleText}
7. confidence 기준:
   - "high": 라벨과 빈칸 경계가 명확하고 항목 연결이 확실함
   - "medium": 대체로 맞지만 약간의 위치/항목 조정이 필요할 수 있음
   - "low": 라벨이 모호하거나 빈칸 경계/항목 매핑이 불확실함 (관리자 확인 필수)
8. 빈칸이 전혀 없는 안내 페이지라면 suggestions를 빈 배열 []로 반환하세요.
9. 같은 페이지에 같은 항목(예: 오늘 날짜, 성명)이 여러 번 나오면 각각 제안해도 됩니다.`;

      const responseSchema = {
        type: "object",
        properties: {
          suggestions: {
            type: "array",
            items: {
              type: "object",
              properties: {
                bindingKey: { type: "string" },
                labelKo: { type: "string" },
                fieldType: { type: "string", enum: ["text", "check", "image"] },
                box_2d: {
                  type: "array",
                  items: { type: "number" },
                },
                confidence: { type: "string", enum: ["high", "medium", "low"] },
                reason: { type: "string" },
              },
              required: ["bindingKey", "labelKo", "fieldType", "box_2d", "confidence"],
            },
          },
        },
        required: ["suggestions"],
      };

      const MAX_RETRIES = 2;
      const RETRY_DELAYS = [1500, 4000];
      let outputText = "";
      let lastErr: any = null;
      let succeeded = false;

      for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
        try {
          const interaction = await ai.interactions.create({
            model: "gemini-3.5-flash-lite",
            store: false,
            generation_config: {
              thinking_level: "low",
            },
            input: [
              {
                type: "image",
                mime_type: resolvedMimeType,
                data: cleanBase64,
              },
              {
                type: "text",
                text: prompt,
              },
            ],
            response_format: {
              type: "text",
              mime_type: "application/json",
              schema: responseSchema,
            },
          });
          outputText = interaction.output_text || "";
          succeeded = true;
          break;
        } catch (err: any) {
          lastErr = err;
          const status = extractHttpStatus(err);
          const isRetryable = status === 429 || status === 503;
          if (!isRetryable || attempt >= MAX_RETRIES) {
            break;
          }
          await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS[attempt] ?? 3000));
        }
      }

      if (!succeeded) {
        const status = extractHttpStatus(lastErr);
        console.error("[AI PDF Auto-Place] upstream error:", status, lastErr?.message || lastErr);
        return res.status(status === 429 ? 429 : 502).json({
          error:
            status === 429
              ? "AI 요청 한도를 초과했습니다. 잠시 후 다시 시도해주세요."
              : "AI 서식 분석 중 오류가 발생했습니다. 잠시 후 다시 시도해주세요.",
        });
      }

      let parsed: any = null;
      try {
        parsed = JSON.parse(outputText || "{}");
      } catch {
        return res.status(502).json({
          error: "AI 응답 형식을 해석하지 못했습니다. 다시 시도해주세요.",
        });
      }

      const rawSuggestions = Array.isArray(parsed?.suggestions) ? parsed.suggestions : [];
      const validatedSuggestions = rawSuggestions
        .slice(0, 80)
        .map((item: any) => {
          const bindingKey = typeof item?.bindingKey === "string" ? item.bindingKey.trim() : "";
          const isCustomKey =
            canUseCustom && (bindingKey === "custom_input" || bindingKey === "custom_check");
          const allowed = allowedKeyMap.get(bindingKey);
          if (!allowed && !isCustomKey) return null;

          const box = Array.isArray(item?.box_2d) ? item.box_2d : null;
          if (!box || box.length !== 4) return null;
          const ymin = Number(box[0]);
          const xmin = Number(box[1]);
          const ymax = Number(box[2]);
          const xmax = Number(box[3]);
          if (
            !Number.isFinite(ymin) ||
            !Number.isFinite(xmin) ||
            !Number.isFinite(ymax) ||
            !Number.isFinite(xmax)
          ) {
            return null;
          }

          const clampedYmin = Math.max(0, Math.min(998, Math.round(ymin)));
          const clampedXmin = Math.max(0, Math.min(998, Math.round(xmin)));
          const clampedYmax = Math.max(clampedYmin + 2, Math.min(1000, Math.round(ymax)));
          const clampedXmax = Math.max(clampedXmin + 2, Math.min(1000, Math.round(xmax)));

          const rawConfidence = typeof item?.confidence === "string" ? item.confidence : "low";
          const confidence: "high" | "medium" | "low" =
            rawConfidence === "high" || rawConfidence === "medium" ? rawConfidence : "low";

          const fieldType: "text" | "check" | "image" = isCustomKey
            ? bindingKey === "custom_check"
              ? "check"
              : "text"
            : allowed!.type;

          const labelKo =
            typeof item?.labelKo === "string" && item.labelKo.trim().length > 0
              ? item.labelKo.trim().slice(0, 80)
              : allowed?.labelKo || (fieldType === "check" ? "체크 항목" : "직접 입력 항목");

          const reason =
            typeof item?.reason === "string" ? item.reason.trim().slice(0, 120) : undefined;

          return {
            bindingKey,
            labelKo,
            fieldType,
            box_2d: [clampedYmin, clampedXmin, clampedYmax, clampedXmax] as [
              number,
              number,
              number,
              number,
            ],
            confidence,
            ...(reason ? { reason } : {}),
          };
        })
        .filter((x: any): x is NonNullable<typeof x> => x !== null);

      return res.json({
        status: "ok",
        pageIndex: resolvedPageIndex,
        suggestions: validatedSuggestions,
      });
    } catch (err: any) {
      console.error("[AI PDF Auto-Place] Error:", err);
      return res.status(500).json({
        error: "AI 자동 배치 처리 중 오류가 발생했습니다.",
      });
    }
  });

  // --- Single-Pass Full Checklist AI OCR Endpoint (Gemini 3.7 Flash) ---
  app.post("/api/ocr/recognize-checklist-full", async (req, res) => {
    const authResult = await verifyStaffRequest(req);
    if (!authResult.ok) return sendStaffAuthError(res, authResult);

    const startTime = performance.now();
    try {
      const { imageBase64 } = req.body;
      if (!imageBase64) {
        return res.status(400).json({ error: "Missing imageBase64 parameter" });
      }

      const ai = getGeminiClient();
      if (!ai) {
        return res.status(503).json({ error: "GEMINI_API_KEY is not configured on server." });
      }

      const cleanBase64 = imageBase64.replace(/^data:image\/[a-zA-Z]+;base64,/, "");

      const prompt = `이 이미지는 한국 행정/비자 업무용 '구직자 체크리스트' 서식 스캔본/사진입니다.
서식에 기재된 인적사항, 체류정보, 학력, 직전/이전 근무처 경력, 근무 희망조건, 특이사항 등 모든 항목(46개 항목)을 판독하여 아래 지정된 JSON 키 구조에 맞춰 한꺼번에 추출해주세요.

[구조화 판독 지침]
1. 텍스트 및 손글씨: 한글, 영어, 숫자, 서명, 볼펜 자국을 정확하게 정밀 인식하세요.
2. 체크박스 / 동그라미(O) 선택: 체크표시(V, X, O 동그라미 마킹)된 옵션 텍스트를 인식하세요 (예: 성별 -> "남" 또는 "여", 결혼여부 -> "결혼" 또는 "미혼", 운전면허 -> "유" 또는 "무").
3. 작성된 내용이 전혀 없거나 공란인 필드는 빈 문자열 ""로 설정하세요.
4. 설명이나 마크다운 문법 없이 오직 순수한 JSON 객체 하나만 출력하세요.

[JSON 출력 키 목록]
{
  "fillDate": "작성일자 (예: 2026.08.12)",
  "bodyHeight": "신장/키 (예: 165 cm 또는 165)",
  "bodyWeight": "체중/몸무게 (예: 76 kg 또는 76)",
  "managementNo": "관리번호 (예: 260812-102)",
  "customerName": "성명 / 위임인 (예: SUNAR NISAN)",
  "registrationNumber": "외국인등록번호 / 나이 (예: 880701-5200047 (38세))",
  "nationality": "국적 (예: 네팔)",
  "customerGender": "성별 (남 또는 여)",
  "customerContact": "연락처 (예: 010-6499-7701)",
  "marriageStatus": "결혼여부 및 동반가족 (결혼, 미혼, 결혼 (배우자 1, 자녀 1) 등)",
  "currentVisa": "현재 체류자격 (예: E-9)",
  "targetVisa": "희망 체류자격 (예: E-7-4R)",
  "education": "최종학력 (고졸, 전문학사, 학사, 석사, 박사 등 체크되거나 기재된 학력 - 최종학력 라인의 앞쪽 칸)",
  "schoolName": "최종학교명 (최종학력 라인의 뒤쪽 칸에 기재된 출신 학교명)",
  "stayPeriod": "국내 체류기간 (예: 2022.08.25 ~ 2027.06.25)",
  "drivingLicense": "국내 운전면허 (유 또는 무)",
  "certificates": "자격증 명칭",
  "jobSeekingPeriod": "구직기간 만료일 (구직기간 칸에 기재된 만료일. 만약 'YYYY.MM.DD ~ YYYY.MM.DD' 표기시 물결표(~) 뒤의 만료일 날짜만 추출)",
  "koreanTopik": "TOPIK 등급 (예: 2급)",
  "koreanKiip": "사회통합프로그램 단계 (예: 3단계)",
  "koreanLevel": "한국어 구사수준 (상, 중, 하 중 체크된 것)",
  "customerAddress": "거주지 주소",
  "prevCompany1_name": "직전 근무처 - 업체명",
  "prevCompany1_ceo": "직전 근무처 - 대표자",
  "prevCompany1_job": "직전 근무처 - 직무",
  "prevCompany1_phone": "직전 근무처 - 연락처",
  "prevCompany1_period": "직전 근무처 - 재직기간",
  "prevCompany1_wage": "직전 근무처 - 급여",
  "prevCompany1_location": "직전 근무처 - 소재지",
  "prevCompany2_name": "이전 근무처 - 업체명",
  "prevCompany2_ceo": "이전 근무처 - 대표자",
  "prevCompany2_job": "이전 근무처 - 직무",
  "prevCompany2_phone": "이전 근무처 - 연락처",
  "prevCompany2_period": "이전 근무처 - 재직기간",
  "prevCompany2_wage": "이전 근무처 - 급여",
  "prevCompany2_location": "이전 근무처 - 소재지",
  "desiredJob": "희망조건 - 희망직종",
  "desiredLocation": "희망조건 - 근무지역",
  "desiredSalary": "희망조건 - 급여",
  "desiredBonus": "희망조건 - 상여금",
  "workDays": "희망조건 - 근무일수",
  "workShift": "희망조건 - 근무형태 (주, 야, 주/야)",
  "shiftRotation": "희망조건 - 교대근무 (O 또는 X)",
  "mealsProvided": "희망조건 - 식사제공 (조식, 중식, 석식)",
  "dormitory": "희망조건 - 기숙사 (O, X, 관계없음)",
  "holidayPreference": "희망조건 - 휴일 (일요일, 공휴일, 매주 토요일 등)",
  "specialNotes": "특이사항 (비고)"
}`;

      const modelName = GEMINI_OCR_MODEL;
      let rawResponseText = "";
      let usedModel = modelName;
      let callSucceeded = false;
      let lastErr: any = null;
      const RETRY_DELAYS = [2000, 5000, 10000];
      const MAX_ADDITIONAL_RETRIES = 3;

      let attempt = 0;
      while (attempt <= MAX_ADDITIONAL_RETRIES) {
        attempt++;
        try {
          const response = await ai.models.generateContent({
            model: modelName,
            contents: [
              {
                role: "user",
                parts: [
                  {
                    inlineData: {
                      mimeType: "image/jpeg",
                      data: cleanBase64,
                    },
                  },
                  {
                    text: prompt,
                  },
                ],
              },
            ],
            config: {
              responseMimeType: "application/json",
            },
          });

          rawResponseText = (response.text || "").trim();
          usedModel = modelName;
          callSucceeded = true;
          break;
        } catch (err: any) {
          lastErr = err;
          const status = extractHttpStatus(err);
          console.warn(`attempt: ${attempt}, status: ${status}, model: ${modelName}`);

          if (status >= 400 && status < 500 && status !== 429) {
            break;
          }
          const isRetryable = status === 503 || status === 429;
          if (!isRetryable) {
            break;
          }
          if (attempt <= MAX_ADDITIONAL_RETRIES) {
            const waitMs = RETRY_DELAYS[attempt - 1] ?? 10000;
            await new Promise((resolve) => setTimeout(resolve, waitMs));
            continue;
          }
          break;
        }
      }

      if (!callSucceeded) {
        return res.status(500).json({
          error: lastErr?.message || "정밀 인식에 실패했습니다.",
        });
      }

      // Sanitize JSON response if wrapped in codeblocks
      let cleanJson = rawResponseText;
      if (cleanJson.startsWith("```json")) {
        cleanJson = cleanJson.replace(/^```json\s*/i, "").replace(/\s*```$/, "");
      } else if (cleanJson.startsWith("```")) {
        cleanJson = cleanJson.replace(/^```\s*/, "").replace(/\s*```$/, "");
      }

      let parsedData: Record<string, string> = {};
      try {
        parsedData = JSON.parse(cleanJson);
      } catch {
        console.error("[Full Checklist OCR] JSON parse error");
        parsedData = {};
      }

      const executionTimeMs = Math.round(performance.now() - startTime);
      console.log(`[Full Checklist OCR] Single-pass completed in ${executionTimeMs}ms using ${usedModel}. Extracted ${Object.keys(parsedData).length} keys.`);

      return res.json({
        status: "ok",
        data: parsedData,
        executionTimeMs,
        callCount: 1,
        model: usedModel,
      });
    } catch (err: any) {
      console.error("[Full Checklist OCR] Internal Server Error:", err);
      return res.status(500).json({ error: err.message || "Failed to process full checklist OCR" });
    }
  });

  // --- Real-time Streaming Full Checklist AI OCR Endpoint (Gemini Stream + SSE) ---
  app.post("/api/ocr/stream-checklist-full", async (req, res) => {
    const authResult = await verifyStaffRequest(req);
    if (!authResult.ok) return sendStaffAuthError(res, authResult);

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");

    try {
      const { imageBase64 } = req.body;
      if (!imageBase64) {
        res.write(`data: ${JSON.stringify({ error: "Missing imageBase64 parameter" })}\n\n`);
        return res.end();
      }

      const ai = getGeminiClient();
      if (!ai) {
        res.write(`data: ${JSON.stringify({ error: "GEMINI_API_KEY is not configured on server." })}\n\n`);
        return res.end();
      }

      const cleanBase64 = imageBase64.replace(/^data:image\/[a-zA-Z]+;base64,/, "");

      const prompt = `이 이미지는 한국 행정/비자 업무용 '구직자 체크리스트' 서식 스캔본/사진입니다.
서식에 기재된 인적사항, 체류정보, 학력, 직전/이전 근무처 경력, 근무 희망조건, 특이사항 등 모든 항목(46개 항목)을 판독하여 아래 지정된 JSON 키 구조에 맞춰 한꺼번에 추출해주세요.

[구조화 판독 지침]
1. 텍스트 및 손글씨: 한글, 영어, 숫자, 서명, 볼펜 자국을 정확하게 정밀 인식하세요.
2. 체크박스 / 동그라미(O) 선택: 체크표시(V, X, O 동그라미 마킹)된 옵션 텍스트를 인식하세요 (예: 성별 -> "남" 또는 "여", 결혼여부 -> "결혼" 또는 "미혼", 운전면허 -> "유" 또는 "무").
3. 작성된 내용이 전혀 없거나 공란인 필드는 빈 문자열 ""로 설정하세요.
4. 설명이나 마크다운 문법 없이 오직 순수한 JSON 객체 하나만 출력하세요.

[JSON 출력 키 목록]
{
  "fillDate": "작성일자 (예: 2026.08.12)",
  "bodyHeight": "신장/키 (예: 165 cm 또는 165)",
  "bodyWeight": "체중/몸무게 (예: 76 kg 또는 76)",
  "managementNo": "관리번호 (예: 260812-102)",
  "customerName": "성명 / 위임인 (예: SUNAR NISAN)",
  "registrationNumber": "외국인등록번호 / 나이 (예: 880701-5200047 (38세))",
  "nationality": "국적 (예: 네팔)",
  "customerGender": "성별 (남 또는 여)",
  "customerContact": "연락처 (예: 010-6499-7701)",
  "marriageStatus": "결혼여부 및 동반가족 (결혼, 미혼, 결혼 (배우자 1, 자녀 1) 등)",
  "currentVisa": "현재 체류자격 (예: E-9)",
  "targetVisa": "희망 체류자격 (예: E-7-4R)",
  "education": "최종학력 (고졸, 전문학사, 학사, 석사, 박사 등 체크되거나 기재된 학력 - 최종학력 라인의 앞쪽 칸)",
  "schoolName": "최종학교명 (최종학력 라인의 뒤쪽 칸에 기재된 출신 학교명)",
  "stayPeriod": "국내 체류기간 (예: 2022.08.25 ~ 2027.06.25)",
  "drivingLicense": "국내 운전면허 (유 또는 무)",
  "certificates": "자격증 명칭",
  "jobSeekingPeriod": "구직기간 만료일 (구직기간 칸에 기재된 만료일. 만약 'YYYY.MM.DD ~ YYYY.MM.DD' 표기시 물결표(~) 뒤의 만료일 날짜만 추출)",
  "koreanTopik": "TOPIK 등급 (예: 2급)",
  "koreanKiip": "사회통합프로그램 단계 (예: 3단계)",
  "koreanLevel": "한국어 구사수준 (상, 중, 하 중 체크된 것)",
  "customerAddress": "거주지 주소",
  "prevCompany1_name": "직전 근무처 - 업체명",
  "prevCompany1_ceo": "직전 근무처 - 대표자",
  "prevCompany1_job": "직전 근무처 - 직무",
  "prevCompany1_phone": "직전 근무처 - 연락처",
  "prevCompany1_period": "직전 근무처 - 재직기간",
  "prevCompany1_wage": "직전 근무처 - 급여",
  "prevCompany1_location": "직전 근무처 - 소재지",
  "prevCompany2_name": "이전 근무처 - 업체명",
  "prevCompany2_ceo": "이전 근무처 - 대표자",
  "prevCompany2_job": "이전 근무처 - 직무",
  "prevCompany2_phone": "이전 근무처 - 연락처",
  "prevCompany2_period": "이전 근무처 - 재직기간",
  "prevCompany2_wage": "이전 근무처 - 급여",
  "prevCompany2_location": "이전 근무처 - 소재지",
  "desiredJob": "희망조건 - 희망직종",
  "desiredLocation": "희망조건 - 근무지역",
  "desiredSalary": "희망조건 - 급여",
  "desiredBonus": "희망조건 - 상여금",
  "workDays": "희망조건 - 근무일수",
  "workShift": "희망조건 - 근무형태 (주, 야, 주/야)",
  "shiftRotation": "희망조건 - 교대근무 (O 또는 X)",
  "mealsProvided": "희망조건 - 식사제공 (조식, 중식, 석식)",
  "dormitory": "희망조건 - 기숙사 (O, X, 관계없음)",
  "holidayPreference": "희망조건 - 휴일 (일요일, 공휴일, 매주 토요일 등)",
  "specialNotes": "특이사항 (비고)"
}`;

      const modelName = GEMINI_OCR_MODEL;
      let streamStarted = false;

      try {
        const responseStream = await ai.models.generateContentStream({
          model: modelName,
          contents: [
            {
              role: "user",
              parts: [
                {
                  inlineData: {
                    mimeType: "image/jpeg",
                    data: cleanBase64,
                  },
                },
                { text: prompt },
              ],
            },
          ],
          config: {
            responseMimeType: "application/json",
          },
        });

        streamStarted = true;
        res.write(`data: ${JSON.stringify({ event: "start", model: modelName })}\n\n`);

        for await (const chunk of responseStream) {
          if (chunk.text) {
            res.write(`data: ${JSON.stringify({ event: "chunk", text: chunk.text })}\n\n`);
          }
        }

        res.write(`data: ${JSON.stringify({ event: "done" })}\n\n`);
        return res.end();
      } catch (err: any) {
        console.warn(`[Stream Checklist OCR] Model ${modelName} failed:`, err?.message || err);
      }

      if (!streamStarted) {
        res.write(`data: ${JSON.stringify({ error: "정밀 인식에 실패했습니다." })}\n\n`);
        return res.end();
      }
    } catch (err: any) {
      console.error("[Stream Checklist OCR] Internal Server Error:", err);
      res.write(`data: ${JSON.stringify({ error: err.message || "Failed streaming OCR" })}\n\n`);
      return res.end();
    }
  });

  // --- Multi-Engine Checklist OCR Endpoint ---
  app.post("/api/ocr/recognize-checklist-engine", async (req, res) => {
    const authResult = await verifyStaffRequest(req);
    if (!authResult.ok) return sendStaffAuthError(res, authResult);

    try {
      const body = req.body || {};
      const { imageBase64, engineMode = "ai_lite" } = body;

      if (!imageBase64) {
        return res.status(400).json({
          success: false,
          error: "Missing imageBase64 parameter",
          message: "이미지 데이터(imageBase64)가 전송되지 않았습니다."
        });
      }

      // 초고속 AI OCR 및 Gemini 기반 엔진 요청 시 GEMINI_API_KEY 사전 검증
      const isGeminiRequired = engineMode === "ai_lite" || engineMode === "ai_precise";
      if (isGeminiRequired && !process.env.GEMINI_API_KEY) {
        return res.status(500).json({
          success: false,
          error: "GEMINI_API_KEY is not configured",
          message: "서버 환경변수에 GEMINI_API_KEY가 설정되어 있지 않습니다."
        });
      }

      const ai = getGeminiClient();

      const result = await processMultiEngineOcr(
        engineMode as OcrEngineMode,
        imageBase64,
        ai,
        () => {
          try {
            return getOAuth2Client();
          } catch (e) {
            return null;
          }
        },
        () => {
          try {
            return google.drive({ version: "v3", auth: getOAuth2Client() });
          } catch (e) {
            return null;
          }
        }
      );

      return res.json({
        success: true,
        ...result
      });
    } catch (err: any) {
      console.error(`[Multi-Engine OCR Error - ${req.body?.engineMode}]`, err);
      return res.status(500).json({
        success: false,
        error: err?.message || "Failed processing OCR with selected engine",
        engine: req.body?.engineMode || "unknown",
      });
    }
  });

  // --- Ultra-fast Gemini Card OCR Endpoint ---
  app.post("/api/ocr/recognize-card-engine", async (req, res) => {
    const authResult = await verifyStaffRequest(req);
    if (!authResult.ok) return sendStaffAuthError(res, authResult);

    try {
      const body = req.body || {};
      const { imageBase64, frontDataUrl, frontDataUrlRotated, backDataUrl, backDataUrlRotated, cardType = "alien_card" } = body;

      const imagesToProcess: string[] = [];
      if (frontDataUrl) imagesToProcess.push(frontDataUrl);
      if (frontDataUrlRotated) imagesToProcess.push(frontDataUrlRotated);
      if (backDataUrl) imagesToProcess.push(backDataUrl);
      if (backDataUrlRotated) imagesToProcess.push(backDataUrlRotated);
      if (imagesToProcess.length === 0 && imageBase64) imagesToProcess.push(imageBase64);

      if (imagesToProcess.length === 0) {
        return res.status(400).json({
          success: false,
          error: "Missing image parameters",
          message: "이미지 데이터가 전송되지 않았습니다."
        });
      }

      const apiKey = process.env.GEMINI_API_KEY?.trim();
      if (!apiKey) {
        return res.status(500).json({
          success: false,
          error: "GEMINI_API_KEY is not configured",
          message: "서버 환경변수에 GEMINI_API_KEY가 설정되어 있지 않습니다."
        });
      }

      const ai = getGeminiClient();
      if (!ai) {
        return res.status(500).json({
          success: false,
          error: "Client initialization failed",
          message: "정밀 인식 서버를 초기화할 수 없습니다."
        });
      }

      const prompt = `이 이미지는 대한민국 외국인등록증(Alien Registration Card) 또는 여권 이미지입니다.

[★ 최우선 핵심 지침: 이미지 회전 및 멀티 레이아웃 자동 인지 ★]
- 이미지가 **90도, 180도, 270도 회전(세로 방향)**되어 있거나 뒤집혀 있을 수 있습니다!
- 이미지 내 글자가 세로로 서 있거나 뒤집혀 있더라도, 회전 방향을 자동 감지하여 텍스트를 바르고 명확하게 읽으세요.
- 한 장의 이미지 내에 **앞면과 뒷면이 동시에 포함**되어 있을 수 있습니다. 양면의 모든 텍스트를 샅샅이 판독하세요.

[필수 항목별 정밀 파싱 규칙]
1. 성명 (fullName):
   - 외국인등록증 앞면의 '성명' / 'Name' 항목에 기재된 영문 대문자 풀네임 (예: "THAPA GOKUL", "KHAN MOHAMMAD").
   - 무의미한 알파벳 반복(예: 'EEE')이나 노이즈는 무시하고, 실제 영문 이름 전체를 기재하세요.
2. 외국인등록번호 (registrationNumber):
   - 13자리 숫자로 구성된 외국인등록번호 (예: "950917-5220032").
3. 생년월일 (birthDate):
   - YYYY.MM.DD 형식 (예: "1995.09.17"). 외국인등록번호 앞 6자리(YYMMDD)와 뒷자리 첫 번째 성별 구분값(5,6,7,8)을 참조하여 정확한 연도(19xx 또는 20xx)를 자동 계산하세요.
4. 국적 (nationality):
   - 외국인등록증의 '국적/지역' / 'Country' 항목 (예: "NEPAL", "VIETNAM", "CHINA", "네팔" 등).
5. 성별 (gender):
   - 외국인등록번호 뒷자리 첫 번째 숫자(1,3,5,7 -> M/남성, 2,4,6,8 -> F/여성) 또는 성별 표기를 참조하여 "남성" 또는 "여성" 또는 "M"/"F".
6. 체류자격 (visaType):
   - 외국인등록증의 '체류자격' / 'Status of Stay' 항목 (예: "E-9", "E-7-4", "F-4", "H-2", "D-2" 등).
7. 발급일자 (issueDate):
   - 앞면 하단 발급일자 YYYY.MM.DD (예: "2023.07.17").
8. 체류기간 만료일 (stayEndDate / stayExpiryDate):
   - 뒷면에 도장/인쇄로 표기된 체류기간 중 가장 최근/마지막의 만료일자 YYYY.MM.DD (예: "2026.06.15").
9. 체류기간 (stayPeriodTable):
   - 뒷면 '체류기간' 표의 각 행을 텍스트 문자열 배열로 추출하세요 (예: ["2023.07.14 ~ 2026.06.15 (확인)"]).
10. 체류지 (addressHistoryTable):
   - 뒷면 '체류지' 표의 각 주소 행을 텍스트 문자열 배열로 추출하세요 (예: ["2023.07.14 전라남도 강진군 도암면 해강로 880-7 (신고)"]).

[필수 추출 JSON 예시]
{
  "detectedSides": ["front", "back"],
  "hasFront": true,
  "hasBack": true,
  "fullName": "THAPA GOKUL",
  "registrationNumber": "950917-5220032",
  "birthDate": "1995.09.17",
  "nationality": "NEPAL",
  "gender": "M",
  "visaType": "E-9",
  "issueDate": "2023.07.17",
  "stayExpiryDate": "2026.06.15",
  "stayPeriodTable": [
    "2023.07.14 ~ 2026.06.15 (확인)"
  ],
  "addressHistoryTable": [
    "2023.07.14 전라남도 강진군 도암면 해강로 880-7 (신고)"
  ]
}

응답은 마크다운 표기 없이 순수 JSON 객체만 반환하세요.`;

      const parts: any[] = [];
      for (const img of imagesToProcess) {
        if (!img || typeof img !== "string") continue;
        const match = img.match(/^data:(image\/[a-zA-Z0-9\+\-]+);base64,(.+)$/);
        if (match) {
          const mimeType = match[1] || "image/jpeg";
          const cleanBase64 = match[2];
          parts.push({ inlineData: { mimeType, data: cleanBase64 } });
        } else {
          const cleanBase64 = img.replace(/^data:image\/[a-zA-Z]+;base64,/, "");
          parts.push({ inlineData: { mimeType: "image/jpeg", data: cleanBase64 } });
        }
      }
      parts.push({ text: prompt });

      const modelUsed = GEMINI_OCR_MODEL;
      let rawJson = "";
      let callSucceeded = false;
      let lastErr: any = null;
      const RETRY_DELAYS = [2000, 5000, 10000];
      const MAX_ADDITIONAL_RETRIES = 3;

      console.log(`[Card OCR] Processing with model: ${modelUsed}`);

      let attempt = 0;
      while (attempt <= MAX_ADDITIONAL_RETRIES) {
        attempt++;
        try {
          const response = await ai.models.generateContent({
            model: modelUsed,
            contents: [
              {
                role: "user",
                parts,
              },
            ],
            config: { responseMimeType: "application/json" },
          });

          rawJson = (response.text || "").trim();
          callSucceeded = true;
          console.log(`[Card OCR] Success with model: ${modelUsed} (attempt ${attempt})`);
          break;
        } catch (err: any) {
          lastErr = err;
          const status = extractHttpStatus(err);
          console.warn(`attempt: ${attempt}, status: ${status}, model: ${modelUsed}`);

          if (status >= 400 && status < 500 && status !== 429) {
            break;
          }
          const isRetryable = status === 503 || status === 429;
          if (!isRetryable) {
            break;
          }
          if (attempt <= MAX_ADDITIONAL_RETRIES) {
            const waitMs = RETRY_DELAYS[attempt - 1] ?? 10000;
            await new Promise((resolve) => setTimeout(resolve, waitMs));
            continue;
          }
          break;
        }
      }

      if (!callSucceeded) {
        return res.status(502).json({
          success: false,
          error: lastErr?.message || "정밀 인식 실행 실패",
          message: "정밀 인식 서버 호출에 실패했습니다."
        });
      }

      let cleanJson = rawJson;
      if (cleanJson.startsWith("```json")) {
        cleanJson = cleanJson.replace(/^```json\s*/i, "").replace(/\s*```$/, "");
      } else if (cleanJson.startsWith("```")) {
        cleanJson = cleanJson.replace(/^```\s*/i, "").replace(/\s*```$/, "");
      }

      let parsedData = {};
      try {
        parsedData = JSON.parse(cleanJson);
      } catch {
        console.warn("[Card OCR] JSON parse error");
      }

      return res.json({
        success: true,
        model: modelUsed,
        data: parsedData,
        rawText: cleanJson
      });
    } catch (err: any) {
      console.error("[Card OCR Endpoint Error]:", err);
      return res.status(500).json({
        success: false,
        error: err?.message || "Card OCR processing failed"
      });
    }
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

  app.get("/api/drive-status", async (req, res) => {
    try {
      if (!adminClientId || !adminClientSecret || !adminRefreshToken) {
        return res.json({ connected: false, reason: "credentials_missing" });
      }
      const client = getOAuth2Client();
      const token = await client.getAccessToken();
      return res.json({ connected: !!token.token });
    } catch (e: any) {
      console.warn("Drive status check failed:", e?.message);
      return res.json({ connected: false, error: e?.message });
    }
  });

  app.all("/api/drive-changes-tools", async (req, res) => {
    await driveChangesToolsHandler(req, res);
  });

  app.all("/api/drive-changes-start-token", async (req, res) => {
    await driveChangesToolsHandler(req, res);
  });

  app.all("/api/drive-changes-preview", async (req, res) => {
    await driveChangesToolsHandler(req, res);
  });

  app.all("/api/drive-changes-sync", async (req, res) => {
    await driveChangesSyncHandler(req, res);
  });

  app.all("/api/drive-action", async (req, res) => {
    await driveActionHandler(req, res);
  });

  app.get(["/api/drive-image/:fileId", "/api/drive-file/:fileId", "/api/drive-download/:fileId"], async (req, res) => {
    req.query.fileId = req.params.fileId;
    if (req.path.includes("download") || req.query.download === "1") {
      req.query.download = "1";
    }
    await driveActionHandler(req, res);
  });

  app.post("/api/ocr", async (req, res) => {
    await ocrHandler(req, res);
  });

  app.post("/api/ensure-folder", async (req, res) => {
    if (
      req.body?.type === "CUSTOMER" ||
      req.body?.type === "JOB_SEEKER" ||
      req.body?.type === "TASK" ||
      req.body?.type === "JOB_COMPANY" ||
      req.body?.type === "COMPANY" ||
      req.body?.type === "DIRECT_JOB" ||
      req.body?.type === "TASK_GUIDE" ||
      req.body?.type === "GUIDE_POST" ||
      req.body?.category === "업무톡톡" ||
      (req.body?.companyName && !req.body?.category) ||
      (req.body?.customerId && !req.body?.category)
    ) {
      return ensureFolderHandler(req, res);
    }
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
      if (taskFolder && typeof taskFolder === "string" && taskFolder.trim()) {
        const trimmed = taskFolder.trim();
        // Defensive check: If taskFolder looks like a Drive ID (alphanumeric, 20+ chars, no spaces, no korean),
        // do not create it as a folder name! Return it directly or use userFolder.
        const isLikelyDriveId = /^[a-zA-Z0-9_-]{20,}$/.test(trimmed);
        if (isLikelyDriveId) {
          console.warn(`[server.ts ensure-folder] Ignored taskFolder as it appears to be a raw Drive ID instead of a folder name: ${trimmed}`);
          targetFolder = trimmed;
        } else {
          targetFolder = await getFolderId(
            drive,
            userFolder,
            trimmed,
            userEmail,
          );
        }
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
      const { customerId, userEmail } = req.body;
      console.log("ensure-customer-folder request body:", {
        customerId,
        userEmail,
      });

      if (!customerId) {
        return res.status(400).json({ error: "Missing customerId" });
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

      // Check Firestore to see if customer already has a driveFolderId or name
      const db = getAdminDb();
      let existingDriveFolderId = null;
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
          console.error("Failed to fetch customer from Firestore in ensure-customer-folder:", dbErr);
        }
      }

      const mergedData = {
        ...cData,
        ...req.body,
      };

      const customerFolderName = buildCustomerFolderName(mergedData);
      let customerFolder = existingDriveFolderId;

      // Check if existingDriveFolderId is actually still in Google Drive
      if (customerFolder) {
        const isValid = await checkDriveFolderExists(drive, customerFolder);
        if (!isValid) {
          console.warn(`[ensure-customer-folder] Customer driveFolderId ${customerFolder} is stale or 404. Resetting...`);
          customerFolder = null;
          if (db && customerDocExists) {
            try {
              await db.collection("customers").doc(customerId).update({
                driveFolderId: null,
                driveFolderWebViewLink: null,
                driveFolderName: null,
              });
            } catch (dbErr) {
              console.error("Failed to reset stale customer driveFolderId in Firestore:", dbErr);
            }
          }
        }
      }
      
      // If no folder exists in DB (or was stale), check Drive by name to avoid duplicates (idempotency)
      if (!customerFolder) {
        const searchRes = await drive.files.list({
          q: `mimeType='application/vnd.google-apps.folder' and name='${customerFolderName.replace(/'/g, "\\'")}' and '${customerDocsFolder}' in parents and trashed=false`,
          fields: "files(id, webViewLink)",
          includeItemsFromAllDrives: true,
          supportsAllDrives: true,
          corpora: "allDrives",
        });
        let customerWebViewLink = null;
        if (searchRes.data.files && searchRes.data.files.length > 0) {
          customerFolder = searchRes.data.files[0].id;
          customerWebViewLink = searchRes.data.files[0].webViewLink || `https://drive.google.com/drive/folders/${customerFolder}`;
        } else {
          // Create new folder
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

        // Save it to Firestore only if customer document exists
        if (db && customerFolder && customerDocExists) {
          try {
            await db.collection("customers").doc(customerId).update({
              driveFolderId: customerFolder,
              driveFolderName: customerFolderName,
              driveFolderWebViewLink: customerWebViewLink || `https://drive.google.com/drive/folders/${customerFolder}`,
            });
          } catch (dbErr) {
            console.error("Failed to save driveFolderId to Firestore:", dbErr);
          }
        }
      }

      // 3. Ensure subfolder: only "공통서류" (do not create 여권/외국인등록증/기타)
      const commonFolder = await getFolderId(drive, customerFolder, "공통서류", userEmail);

      res.json({
        folderId: customerFolder,
        subfolders: {
          passport: commonFolder,
          alien_registration_card: commonFolder,
          common: commonFolder,
          etc: commonFolder,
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

  // --- Ensure Jobseeker Folder Endpoint ---
  // Structure: NAMU_Uploads/고객문서/{CustomerFolderName}/{ManagementNo}_{RepresentativeName}
  app.post("/api/ensure-jobseeker-folder", async (req, res) => {
    console.log("POST /api/ensure-jobseeker-folder requested");
    try {
      const { customerId, managementNo, userEmail } = req.body;

      console.log("ensure-jobseeker-folder request body:", {
        customerId,
        managementNo,
        userEmail,
      });

      if (!customerId || !managementNo) {
        return res.status(400).json({ error: "Missing customerId or managementNo" });
      }

      const client = getOAuth2Client();
      const drive = google.drive({ version: "v3", auth: client });
      const db = getAdminDb();

      // 1. Fetch customer from Firestore using customerId to get verified customer data and driveFolderId
      let customerDriveFolderId: string | null = null;
      let customerDocExists = false;
      let custData: any = {};

      if (db) {
        try {
          const custDocRef = db.collection("customers").doc(customerId);
          const custDocSnap = await custDocRef.get();
          if (custDocSnap.exists) {
            customerDocExists = true;
            custData = custDocSnap.data() || {};
            customerDriveFolderId = custData.driveFolderId || null;
          }
        } catch (dbErr) {
          console.error("Failed to fetch customer from Firestore in ensure-jobseeker-folder:", dbErr);
        }
      }

      const mergedCustomerData = {
        ...custData,
        ...req.body,
      };

      // 2. Ensure customer parent folder (NAMU_Uploads/고객문서/{CustomerFolderName})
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

      const customerFolderName = buildCustomerFolderName(mergedCustomerData);

      // Check if customerDriveFolderId is valid in Google Drive
      if (customerDriveFolderId) {
        const isValid = await checkDriveFolderExists(drive, customerDriveFolderId);
        if (!isValid) {
          console.warn(`[ensure-jobseeker-folder] Customer driveFolderId ${customerDriveFolderId} is stale or 404. Resetting...`);
          customerDriveFolderId = null;
          if (db && customerDocExists) {
            try {
              await db.collection("customers").doc(customerId).update({
                driveFolderId: null,
                driveFolderWebViewLink: null,
                driveFolderName: null,
              });
            } catch (dbErr) {
              console.error("Failed to reset stale customer driveFolderId in Firestore:", dbErr);
            }
          }
        }
      }

      // If customer document does not have driveFolderId or needs creation/lookup
      if (!customerDriveFolderId) {
        const searchCustomerFolderRes = await drive.files.list({
          q: `mimeType='application/vnd.google-apps.folder' and name='${customerFolderName.replace(/'/g, "\\'")}' and '${customerDocsFolder}' in parents and trashed=false`,
          fields: "files(id, webViewLink)",
          includeItemsFromAllDrives: true,
          supportsAllDrives: true,
          corpora: "allDrives",
        });

        let customerWebViewLink: string | null = null;
        if (searchCustomerFolderRes.data.files && searchCustomerFolderRes.data.files.length > 0) {
          customerDriveFolderId = searchCustomerFolderRes.data.files[0].id!;
          customerWebViewLink = searchCustomerFolderRes.data.files[0].webViewLink || `https://drive.google.com/drive/folders/${customerDriveFolderId}`;
        } else {
          const newCustFolder = await drive.files.create({
            requestBody: {
              name: customerFolderName,
              mimeType: "application/vnd.google-apps.folder",
              parents: [customerDocsFolder],
            },
            fields: "id, webViewLink",
          });
          customerDriveFolderId = newCustFolder.data.id!;
          customerWebViewLink = newCustFolder.data.webViewLink || `https://drive.google.com/drive/folders/${customerDriveFolderId}`;

          if (userEmail && customerDriveFolderId) {
            try {
              await drive.permissions.create({
                fileId: customerDriveFolderId,
                requestBody: { role: "writer", type: "user", emailAddress: userEmail },
              });
            } catch (e) {}
          }
        }

        // Save customer driveFolderId to Firestore only if customer document exists
        if (db && customerDriveFolderId && customerDocExists) {
          try {
            await db.collection("customers").doc(customerId).update({
              driveFolderId: customerDriveFolderId,
              driveFolderName: customerFolderName,
              driveFolderWebViewLink: customerWebViewLink || `https://drive.google.com/drive/folders/${customerDriveFolderId}`,
            });
          } catch (dbErr) {
            console.error("Failed to update customer driveFolderId:", dbErr);
          }
        }
      }

      // 3. Ensure Job Seeker Folder: "{관리번호}_{대표성명}" (e.g. "260715-101_KHATRI PREM BAHADUR")
      const jobseekerFolderName = buildJobSeekerFolderName(managementNo, mergedCustomerData);
      let jobseekerFolderId: string | null = null;
      let jobseekerWebViewLink: string | null = null;

      // Check if folder already exists in Drive under customer folder (Idempotency / avoid duplicates)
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

      res.json({
        success: true,
        managementNo,
        customerId,
        driveFolderId: jobseekerFolderId,
        driveFolderName: jobseekerFolderName,
        driveFolderWebViewLink: jobseekerWebViewLink || `https://drive.google.com/drive/folders/${jobseekerFolderId}`,
      });
    } catch (error: any) {
      console.error("Critical error in ensure-jobseeker-folder:", error);
      const message =
        error.response?.data?.error?.message ||
        error.message ||
        "Unknown Drive error";
      res.status(error.response?.status || 500).json({ error: message });
    }
  });

  // --- Ensure Task Folder Endpoint ---
  // Structure: NAMU_Uploads/고객문서/{CustomerFolderName}/{SerialNumber}_{TaskContent}
  app.post("/api/ensure-task-folder", async (req, res) => {
    console.log("POST /api/ensure-task-folder requested");
    try {
      const { customerId, taskId, serialNumber, taskContent, userEmail } = req.body;

      console.log("ensure-task-folder request body:", {
        customerId,
        taskId,
        serialNumber,
        taskContent,
        userEmail,
      });

      if (!customerId || !serialNumber) {
        return res.status(400).json({ error: "Missing customerId or serialNumber" });
      }

      const client = getOAuth2Client();
      const drive = google.drive({ version: "v3", auth: client });
      const db = getAdminDb();

      // 1. Fetch customer from Firestore using customerId to get verified customer data and driveFolderId
      let customerDriveFolderId: string | null = null;
      let customerDocExists = false;
      let custData: any = {};

      if (db) {
        try {
          const custDocRef = db.collection("customers").doc(customerId);
          const custDocSnap = await custDocRef.get();
          if (custDocSnap.exists) {
            customerDocExists = true;
            custData = custDocSnap.data() || {};
            customerDriveFolderId = custData.driveFolderId || null;
          }
        } catch (dbErr) {
          console.error("Failed to fetch customer from Firestore in ensure-task-folder:", dbErr);
        }
      }

      const mergedCustomerData = {
        ...custData,
        ...req.body,
      };

      // 2. Ensure customer parent folder (NAMU_Uploads/고객문서/{CustomerFolderName})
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

      const customerFolderName = buildCustomerFolderName(mergedCustomerData);

      // Check if customerDriveFolderId is valid in Google Drive
      if (customerDriveFolderId) {
        const isValid = await checkDriveFolderExists(drive, customerDriveFolderId);
        if (!isValid) {
          console.warn(`[ensure-task-folder] Customer driveFolderId ${customerDriveFolderId} is stale or 404. Resetting...`);
          customerDriveFolderId = null;
          if (db && customerDocExists) {
            try {
              await db.collection("customers").doc(customerId).update({
                driveFolderId: null,
                driveFolderWebViewLink: null,
                driveFolderName: null,
              });
            } catch (dbErr) {
              console.error("Failed to reset stale customer driveFolderId in Firestore:", dbErr);
            }
          }
        }
      }

      // If customer document does not have driveFolderId or needs creation/lookup
      if (!customerDriveFolderId) {
        const searchCustomerFolderRes = await drive.files.list({
          q: `mimeType='application/vnd.google-apps.folder' and name='${customerFolderName.replace(/'/g, "\\'")}' and '${customerDocsFolder}' in parents and trashed=false`,
          fields: "files(id, webViewLink)",
          includeItemsFromAllDrives: true,
          supportsAllDrives: true,
          corpora: "allDrives",
        });

        let customerWebViewLink: string | null = null;
        if (searchCustomerFolderRes.data.files && searchCustomerFolderRes.data.files.length > 0) {
          customerDriveFolderId = searchCustomerFolderRes.data.files[0].id!;
          customerWebViewLink = searchCustomerFolderRes.data.files[0].webViewLink || `https://drive.google.com/drive/folders/${customerDriveFolderId}`;
        } else {
          const newCustFolder = await drive.files.create({
            requestBody: {
              name: customerFolderName,
              mimeType: "application/vnd.google-apps.folder",
              parents: [customerDocsFolder],
            },
            fields: "id, webViewLink",
          });
          customerDriveFolderId = newCustFolder.data.id!;
          customerWebViewLink = newCustFolder.data.webViewLink || `https://drive.google.com/drive/folders/${customerDriveFolderId}`;

          if (userEmail && customerDriveFolderId) {
            try {
              await drive.permissions.create({
                fileId: customerDriveFolderId,
                requestBody: { role: "writer", type: "user", emailAddress: userEmail },
              });
            } catch (e) {}
          }
        }

        // Save customer driveFolderId to Firestore only if customer document exists
        if (db && customerDriveFolderId && customerDocExists) {
          try {
            await db.collection("customers").doc(customerId).update({
              driveFolderId: customerDriveFolderId,
              driveFolderName: customerFolderName,
              driveFolderWebViewLink: customerWebViewLink || `https://drive.google.com/drive/folders/${customerDriveFolderId}`,
            });
          } catch (dbErr) {
            console.error("Failed to update customer driveFolderId:", dbErr);
          }
        }
      }

      // 3. Ensure Task Folder: "{serialNumber}_{taskContent}" or just "{serialNumber}"
      const rawFolderName = taskContent ? `${serialNumber}_${taskContent}` : serialNumber;
      
      // Sanitize folder name by stripping " and replacing / \ ? * : < > | with _ and trimming
      const cleanFolderName = rawFolderName
        .replace(/"/g, "")
        .replace(/[\/\\?*:<>|]/g, "_")
        .replace(/\s+/g, " ")
        .trim();

      let taskFolderId: string | null = null;
      let taskFolderWebViewLink: string | null = null;

      // Check if folder already exists in Drive under customer folder (Idempotency / avoid duplicates)
      const searchTaskFolderRes = await drive.files.list({
        q: `mimeType='application/vnd.google-apps.folder' and name='${cleanFolderName.replace(/'/g, "\\'")}' and '${customerDriveFolderId}' in parents and trashed=false`,
        fields: "files(id, name, webViewLink)",
        includeItemsFromAllDrives: true,
        supportsAllDrives: true,
        corpora: "allDrives",
      });

      if (searchTaskFolderRes.data.files && searchTaskFolderRes.data.files.length > 0) {
        taskFolderId = searchTaskFolderRes.data.files[0].id!;
        taskFolderWebViewLink = searchTaskFolderRes.data.files[0].webViewLink || `https://drive.google.com/drive/folders/${taskFolderId}`;
      } else {
        const createdFolder = await drive.files.create({
          requestBody: {
            name: cleanFolderName,
            mimeType: "application/vnd.google-apps.folder",
            parents: [customerDriveFolderId],
          },
          fields: "id, name, webViewLink",
        });
        taskFolderId = createdFolder.data.id!;
        taskFolderWebViewLink = createdFolder.data.webViewLink || `https://drive.google.com/drive/folders/${taskFolderId}`;

        if (userEmail && taskFolderId) {
          try {
            await drive.permissions.create({
              fileId: taskFolderId,
              requestBody: { role: "writer", type: "user", emailAddress: userEmail },
            });
          } catch (e) {}
        }
      }

      // 4. Update task document directly in Firestore if taskId is provided
      if (db && taskId && taskFolderId) {
        try {
          await db.collection("tasks").doc(taskId).set({
            driveFolderId: taskFolderId,
            driveFolderWebViewLink: taskFolderWebViewLink || `https://drive.google.com/drive/folders/${taskFolderId}`,
            driveFolderName: cleanFolderName,
          }, { merge: true });
          console.log(`Successfully saved task drive folder to tasks/${taskId}`);
        } catch (dbErr) {
          console.error("Failed to update tasks collection driveFolderId:", dbErr);
        }
      }

      res.json({
        success: true,
        serialNumber,
        customerId,
        taskId: taskId || null,
        driveFolderId: taskFolderId,
        driveFolderName: cleanFolderName,
        driveFolderWebViewLink: taskFolderWebViewLink || `https://drive.google.com/drive/folders/${taskFolderId}`,
      });
    } catch (error: any) {
      console.error("Critical error in ensure-task-folder:", error);
      const message =
        error.response?.data?.error?.message ||
        error.message ||
        "Unknown Drive error";
      res.status(error.response?.status || 500).json({ error: message });
    }
  });

  // --- Move Drive File Endpoint ---
  app.post("/api/move-drive-file", async (req, res) => {
    try {
      const { fileId, addParents, removeParents } = req.body;
      if (!fileId || !addParents) {
        return res.status(400).json({ error: "Missing fileId or addParents" });
      }
      const client = getOAuth2Client();
      const drive = google.drive({ version: "v3", auth: client });
      
      const updateParams: any = {
        fileId,
        addParents,
        fields: "id, parents",
      };
      if (removeParents) {
        updateParams.removeParents = removeParents;
      }
      
      const response = await drive.files.update(updateParams);
      res.json({ success: true, file: response.data });
    } catch (error: any) {
      console.error("Failed to move drive file:", error);
      res.status(500).json({ error: error.message || "Failed to move file" });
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
      const staffAuth = (req as any).staffAuth || (await verifyStaffRequest(req));
      if (!staffAuth.ok) {
        sendStaffAuthError(res, staffAuth);
        return;
      }
      if (!requireStaffRole(res, staffAuth, ["admin"])) {
        return;
      }

      const { category, templateName } = req.body;
      const safeCategory =
        (typeof category === "string" ? category : "")
          .replace(/[/\\?%*:|"<>]/g, "_")
          .trim() || "Others";
      const safeTemplateName = (
        typeof templateName === "string" ? templateName : ""
      )
        .replace(/[/\\?%*:|"<>]/g, "_")
        .trim();

      const client = getOAuth2Client();
      const drive = google.drive({ version: "v3", auth: client });

      const rootFolder = await getFolderId(drive, null, "NAMU_Uploads");
      const templatesRoot = await getFolderId(drive, rootFolder, "서식관리");
      const catFolder = await getFolderId(drive, templatesRoot, safeCategory);

      let targetFolderId = catFolder;
      if (safeTemplateName) {
        targetFolderId = await getFolderId(drive, catFolder, safeTemplateName);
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
    const file = req.file;
    try {
      const staffAuth = (req as any).staffAuth || (await verifyStaffRequest(req));
      if (!staffAuth.ok) {
        sendStaffAuthError(res, staffAuth);
        return;
      }

      const { folderId, filename, makePublic } = req.body;

      if (!file) return res.status(400).send("No file uploaded");
      if (!folderId || typeof folderId !== "string" || folderId.includes("/")) {
        return res.status(400).json({ error: "Invalid folderId" });
      }

      const client = getOAuth2Client();
      const drive = google.drive({ version: "v3", auth: client });

      const media = {
        mimeType: file.mimetype,
        body: fs.createReadStream(file.path),
      };

      const driveRes = await drive.files.create({
        requestBody: {
          name: (typeof filename === "string" && filename.trim() ? filename.trim() : file.originalname).replace(/[/\\]/g, "_"),
          parents: [folderId.trim()],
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

      res.json(driveRes.data);
    } catch (error: any) {
      console.error("Server Drive upload error:", error);
      const message =
        error.response?.data?.error?.message ||
        error.message ||
        "Unknown Drive error";
      res.status(500).json({ error: message });
    } finally {
      if (file?.path) {
        fs.unlink(file.path, (err) => {
          if (err) console.error("Temp file deletion failed:", err);
        });
      }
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
      res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');

      // Use encodeURIComponent to support non-ASCII characters in filename
      const encodedFileName = encodeURIComponent(fileName);

      // Set Content-Disposition to inline for images/PDFs, attachment for others
      if (mimeType.startsWith('image/') || mimeType === 'application/pdf') {
        res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodedFileName}`);
      } else {
        res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodedFileName}`);
      }

      const stream = response.data;
      const cleanup = () => {
        if (stream && !stream.destroyed && typeof stream.destroy === "function") {
          stream.destroy();
        }
      };

      req.on("close", cleanup);
      res.on("close", cleanup);

      stream
        .on("end", () => {
          req.off("close", cleanup);
          res.off("close", cleanup);
        })
        .on("error", (err: any) => {
          req.off("close", cleanup);
          res.off("close", cleanup);
          cleanup();

          const isAbort =
            err?.message === "aborted" ||
            err?.message?.includes?.("aborted") ||
            err?.code === "ERR_STREAM_PREMATURE_CLOSE" ||
            err?.code === "ECONNRESET" ||
            err?.name === "AbortError" ||
            req.destroyed ||
            res.destroyed ||
            res.writableEnded;

          if (!isAbort) {
            console.error("Error downloading file:", err);
          }

          if (!res.headersSent && !res.destroyed && !res.writableEnded) {
            res.status(500).send("Error downloading file");
          }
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
      const staffAuth = (req as any).staffAuth || (await verifyStaffRequest(req));
      if (!staffAuth?.ok) {
        sendStaffAuthError(res, staffAuth);
        return;
      }
      const permCtx = await loadServerPermissionContext(req, staffAuth);
      if (
        !requireAnyPermission(
          res,
          permCtx,
          [
            { menu: "task-list", action: "delete" },
            { menu: "customer-list", action: "delete" },
            { menu: "task-guide", action: "delete" },
            { menu: "immigration-tasks", action: "delete" },
          ],
          "파일 삭제 권한이 없습니다."
        )
      ) {
        return;
      }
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

  app.post("/api/drive-trash/:fileId", async (req, res) => {
    try {
      const staffAuth = (req as any).staffAuth || (await verifyStaffRequest(req));
      if (!staffAuth?.ok) {
        sendStaffAuthError(res, staffAuth);
        return;
      }
      const permCtx = await loadServerPermissionContext(req, staffAuth);
      if (
        !requireAnyPermission(
          res,
          permCtx,
          [
            { menu: "task-list", action: "delete" },
            { menu: "customer-list", action: "delete" },
            { menu: "task-guide", action: "delete" },
            { menu: "immigration-tasks", action: "delete" },
          ],
          "파일 삭제 권한이 없습니다."
        )
      ) {
        return;
      }
      const { fileId } = req.params;
      const client = getOAuth2Client();
      const drive = google.drive({ version: "v3", auth: client });
      await drive.files.update({
        fileId,
        requestBody: { trashed: true }
      });
      res.json({ success: true });
    } catch (error: any) {
      if (error.response?.status === 404 || error.status === 404) {
        res.json({ success: true, message: "File already not found or trashed" });
        return;
      }
      console.error("Error moving file to trash in drive:", error);
      res.status(500).json({ error: error.message });
    }
  });

  app.get("/api/drive-list-folder/:folderId", async (req, res) => {
    try {
      const { folderId } = req.params;
      const client = getOAuth2Client();
      const drive = google.drive({ version: "v3", auth: client });
      const response = await drive.files.list({
        q: `'${folderId}' in parents and trashed = false`,
        fields: "files(id, name, mimeType, size, webViewLink, modifiedTime, parents)",
        pageSize: 1000,
        includeItemsFromAllDrives: true,
        supportsAllDrives: true,
        corpora: "allDrives",
      });
      res.json({ files: response.data.files || [] });
    } catch (error: any) {
      console.error("Error listing files in drive folder:", error);
      res.status(500).json({ error: error.message });
    }
  });

  // Vite middleware for development
  app.delete("/api/drive-folder/:folderId", async (req, res) => {
    try {
      const staffAuth = (req as any).staffAuth || (await verifyStaffRequest(req));
      if (!staffAuth?.ok) {
        sendStaffAuthError(res, staffAuth);
        return;
      }
      const permCtx = await loadServerPermissionContext(req, staffAuth);
      if (
        !requireAnyPermission(
          res,
          permCtx,
          [
            { menu: "task-list", action: "delete" },
            { menu: "customer-list", action: "delete" },
            { menu: "task-guide", action: "delete" },
            { menu: "immigration-tasks", action: "delete" },
          ],
          "폴더 삭제 권한이 없습니다."
        )
      ) {
        return;
      }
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
      const staffAuth = (req as any).staffAuth || (await verifyStaffRequest(req));
      if (!staffAuth?.ok) {
        sendStaffAuthError(res, staffAuth);
        return;
      }
      if (!requireStaffRole(res, staffAuth, ["admin"])) {
        return;
      }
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
  async function verifyAuthenticatedUser(req: express.Request, res: express.Response) {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      res.status(401).json({
        status: "error",
        code: "UNAUTHORIZED",
        message: "인증되지 않은 요청입니다."
      });
      return null;
    }
    const idToken = authHeader.split("Bearer ")[1];
    try {
      const decodedToken = await getAdminAuth().verifyIdToken(idToken);
      const db = getAdminDb();
      let role = null;
      let email = decodedToken.email;
      try {
        const userSnap = await db.collection("users").doc(decodedToken.uid).get();
        if (userSnap.exists) {
          const udata = userSnap.data();
          role = udata?.role;
          email = udata?.email || email;
        }
      } catch (e) {
        console.warn("[Auth] Could not read user profile from users collection:", e);
      }
      return { uid: decodedToken.uid, email: email, role: role || "user" };
    } catch (error) {
      console.error("[Auth] Failed to verify ID token for user:", error);
      res.status(401).json({
        status: "error",
        code: "UNAUTHORIZED",
        message: "유효하지 않은 토큰입니다."
      });
      return null;
    }
  }

  async function verifyAdminUser(req: express.Request, res: express.Response) {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      res.status(401).json({ error: "인증되지 않은 요청입니다." });
      return null;
    }
    const idToken = authHeader.split("Bearer ")[1];
    try {
      const decodedToken = await getAdminAuth().verifyIdToken(idToken);
      const db = getAdminDb();
      const userEmail = (decodedToken.email || "").toLowerCase();
      const isSuperAdmin = userEmail === "sangyeon.kor@gmail.com" || userEmail === "mp.sangyeon@gmail.com";
      let role = null;
      let email = decodedToken.email;
      try {
        const userSnap = await db.collection("users").doc(decodedToken.uid).get();
        if (userSnap.exists) {
          const udata = userSnap.data();
          role = udata?.role;
          email = udata?.email || email;
        }
      } catch (e) {
        console.warn("[Auth] Could not read user profile from users collection:", e);
      }

      if (!isSuperAdmin && role !== "admin" && role !== "manager") {
        res.status(403).json({ error: "관리자 권한이 필요합니다." });
        return null;
      }
      return { uid: decodedToken.uid, email: email || decodedToken.email, role: role || (isSuperAdmin ? "admin" : "manager") };
    } catch (error) {
      console.error("[Auth] Failed to verify ID token:", error);
      res.status(401).json({ error: "유효하지 않은 토큰입니다." });
      return null;
    }
  }

  // Task Hard Delete Endpoint
  app.post("/api/task-hard-delete", async (req, res) => {
    try {
      const staffAuth = (req as any).staffAuth || (await verifyStaffRequest(req));
      if (!staffAuth?.ok) {
        sendStaffAuthError(res, staffAuth);
        return;
      }
      const permCtx = await loadServerPermissionContext(req, staffAuth);
      if (!canServer(permCtx, "task-list", "delete")) {
        return res.status(403).json({ error: "업무 삭제 권한이 없습니다." });
      }
      const taskScope = getServerMenuScope(permCtx, "task-list");
      const adminUser = { uid: staffAuth.uid, email: staffAuth.email, role: permCtx.role };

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

      if (taskScope === "own" && taskData?.assignedStaffId !== staffAuth.uid) {
        return res.status(403).json({ error: "본인 담당 업무만 삭제할 수 있습니다." });
      }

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

      // Collect linked foreign job seekers to delete along with this task card
      const jobSeekersToDelete: string[] = [];
      if (taskData.foreignJobSeekerId) {
        jobSeekersToDelete.push(taskData.foreignJobSeekerId);
      }
      if (taskData.jobSeekerId && !jobSeekersToDelete.includes(taskData.jobSeekerId)) {
        jobSeekersToDelete.push(taskData.jobSeekerId);
      }

      try {
        const seekersByTaskId = await db.collection("foreign_job_seekers").where("taskId", "==", taskId).get();
        for (const d of seekersByTaskId.docs) {
          if (!jobSeekersToDelete.includes(d.id)) {
            jobSeekersToDelete.push(d.id);
          }
        }
      } catch (fErr) {
        console.warn("[Task Delete] Error querying foreign_job_seekers by taskId:", fErr);
      }

      if (taskData.managementNo) {
        try {
          const seekersByMgt = await db.collection("foreign_job_seekers").where("managementNo", "==", taskData.managementNo).get();
          for (const d of seekersByMgt.docs) {
            if (!jobSeekersToDelete.includes(d.id)) {
              jobSeekersToDelete.push(d.id);
            }
          }
        } catch (fErr) {
          console.warn("[Task Delete] Error querying foreign_job_seekers by managementNo:", fErr);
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
        requestedBy: adminUser.email || adminUser.uid
      };
      await db.collection("deletion_operations").doc(opId).set(operationData);

      let drive: any = null;
      try {
        const client = getOAuth2Client();
        drive = google.drive({ version: "v3", auth: client });
      } catch (clientErr) {
        console.warn("[Task Delete] Google Drive client not configured or available:", clientErr);
      }

      await db.collection("deletion_operations").doc(opId).update({ status: "deleting_drive", updatedAt: new Date() });

      const completedFiles: string[] = [];
      const failedFiles: any[] = [];

      if (drive) {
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
      }

      await db.collection("deletion_operations").doc(opId).update({
        status: "deleting_metadata",
        completedFilesCount: completedFiles.length,
        failedFilesCount: failedFiles.length,
        completedFiles,
        failedFiles,
        updatedAt: new Date()
      });

      // Delete task_files
      for (const f of taskFilesList) {
        try {
          await db.collection("task_files").doc(f.id).delete();
        } catch (err: any) {
          console.error(`[Task Delete] Firestore task_files delete failure ${f.id}:`, err);
        }
      }

      // Delete linked foreign job seekers and their managementNo task files (leaving customer cards intact)
      for (const seekerId of jobSeekersToDelete) {
        try {
          const seekerDoc = await db.collection("foreign_job_seekers").doc(seekerId).get();
          if (seekerDoc.exists) {
            const seekerData = seekerDoc.data();
            if (drive && seekerData.driveFolderId && seekerData.driveFolderId !== customerDriveFolderId && !isProtectedDriveId(seekerData.driveFolderId, seekerData.driveFolderName)) {
              try {
                await drive.files.delete({ fileId: seekerData.driveFolderId });
              } catch (seErr: any) {
                console.warn(`[Task Delete] Failed to delete seeker drive folder ${seekerData.driveFolderId}:`, seErr.message);
              }
            }
            if (seekerData.managementNo) {
              const seekerTfSnap = await db.collection("task_files").where("managementNo", "==", seekerData.managementNo).get();
              for (const tfDoc of seekerTfSnap.docs) {
                try {
                  await db.collection("task_files").doc(tfDoc.id).delete();
                } catch (tfErr) {
                  // ignore
                }
              }
            }
            await db.collection("foreign_job_seekers").doc(seekerId).delete();
            console.log(`[Task Delete] Deleted linked foreign_job_seekers document: ${seekerId}`);
          }
        } catch (sDelErr) {
          console.error(`[Task Delete] Error deleting linked seeker ${seekerId}:`, sDelErr);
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
        deletedJobSeekersCount: jobSeekersToDelete.length,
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
      const staffAuth = (req as any).staffAuth || (await verifyStaffRequest(req));
      if (!staffAuth?.ok) {
        sendStaffAuthError(res, staffAuth);
        return;
      }
      const permCtx = await loadServerPermissionContext(req, staffAuth);
      if (!canServer(permCtx, "customer-list", "delete")) {
        return res.status(403).json({ error: "고객 삭제 권한이 없습니다." });
      }
      if (getServerMenuScope(permCtx, "customer-list") === "own" && permCtx.role !== "admin") {
        return res.status(403).json({ error: "전체 범위 권한이 있는 경우에만 고객 영구 삭제가 가능합니다." });
      }
      const adminUser = { uid: staffAuth.uid, email: staffAuth.email, role: permCtx.role };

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

  // Document Recognition Settings Endpoints (Strict Admin Protection)
  app.get("/api/document-recognition-settings/:docType", async (req, res) => {
    try {
      const user = await verifyAuthenticatedUser(req, res);
      if (!user) return;

      const docType = req.params.docType || "workChecklist";
      const db = getAdminDb();
      const docSnap = await db.collection("documentRecognitionSettings").doc(docType).get();

      if (!docSnap.exists) {
        return res.json({ success: true, exists: false, data: null });
      }

      res.json({ success: true, exists: true, data: docSnap.data() });
    } catch (error: any) {
      console.error("[Document Recognition Settings] Fetch error:", error);
      res.status(500).json({ error: error.message || "Internal server error" });
    }
  });

  app.post("/api/document-recognition-settings/:docType", async (req, res) => {
    try {
      const staffAuth = (req as any).staffAuth || (await verifyStaffRequest(req));
      if (!staffAuth?.ok) {
        sendStaffAuthError(res, staffAuth);
        return;
      }
      if (!requireStaffRole(res, staffAuth, ["admin"])) {
        return;
      }
      const adminUser = staffAuth;

      const docType = req.params.docType || "workChecklist";
      const { templateWidth, templateHeight, regions, templateImageUrl, version } = req.body;

      if (!regions || typeof regions !== "object") {
        return res.status(400).json({ error: "유효한 regions 객체가 필요합니다." });
      }

      const db = getAdminDb();
      const payload = {
        documentType: docType,
        templateWidth: Number(templateWidth) || 0,
        templateHeight: Number(templateHeight) || 0,
        regions,
        templateImageUrl: templateImageUrl || "",
        version: version || 1,
        updatedAt: new Date().toISOString(),
        updatedBy: adminUser.email || adminUser.uid,
      };

      await db.collection("documentRecognitionSettings").doc(docType).set(payload, { merge: true });

      res.json({ success: true, message: "문서 인식 설정이 저장되었습니다.", data: payload });
    } catch (error: any) {
      console.error("[Document Recognition Settings] Save error:", error);
      res.status(500).json({ error: error.message || "Internal server error" });
    }
  });

  app.delete("/api/document-recognition-settings/:docType", async (req, res) => {
    try {
      const staffAuth = (req as any).staffAuth || (await verifyStaffRequest(req));
      if (!staffAuth?.ok) {
        sendStaffAuthError(res, staffAuth);
        return;
      }
      if (!requireStaffRole(res, staffAuth, ["admin"])) {
        return;
      }

      const docType = req.params.docType || "workChecklist";
      const db = getAdminDb();
      await db.collection("documentRecognitionSettings").doc(docType).delete();

      res.json({ success: true, message: "문서 인식 설정이 삭제되었습니다." });
    } catch (error: any) {
      console.error("[Document Recognition Settings] Delete error:", error);
      res.status(500).json({ error: error.message || "Internal server error" });
    }
  });

  // Admin Complete Data Reset Endpoint (Authoritative Server-Side Cleanup)
  app.post("/api/admin/clear-test-data", async (req, res) => {
    try {
      const staffAuth = (req as any).staffAuth || (await verifyStaffRequest(req));
      if (!staffAuth?.ok) {
        sendStaffAuthError(res, staffAuth);
        return;
      }
      if (!requireStaffRole(res, staffAuth, ["admin"])) {
        return;
      }
      const adminUser = staffAuth;

      const db = getAdminDb();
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
          console.error(`[Clear Data] Error clearing collection ${colName}:`, colErr);
          deletedCounts[colName] = -1;
        }
      }

      console.log(`[Clear Data] Successfully wiped collections by admin (${adminUser.email}):`, deletedCounts);

      res.json({
        success: true,
        message: "모든 테스트 데이터가 안전하게 초기화되었습니다.",
        deletedCounts
      });
    } catch (error: any) {
      console.error("[Clear Data] Server error:", error);
      res.status(500).json({ error: error.message || "데이터 초기화 실패" });
    }
  });

  // Document OCR via Google Drive API
  app.post("/api/document-ocr", upload.single("file"), async (req, res) => {
    let uploadedTempPath: string | null = null;
    let createdDriveDocId: string | null = null;

    try {
      // 1. 로그인 및 요청 권한 확인
      const user = await verifyAuthenticatedUser(req, res);
      if (!user) return;

      const file = req.file;
      const storagePath = req.body?.storagePath || req.body?.filePath;
      const originalFilename = req.body?.filename || file?.originalname || "document";

      let fileBuffer: Buffer | null = null;
      let detectedMimeType: string = "";
      let fileSize: number = 0;

      if (file) {
        uploadedTempPath = file.path;
        fileSize = file.size;
        detectedMimeType = file.mimetype;
        try {
          fileBuffer = fs.readFileSync(file.path);
        } catch (readErr) {
          console.error("[Document OCR] Failed to read uploaded temp file");
          return res.status(400).json({
            status: "error",
            code: "DRIVE_OCR_FAILED",
            message: "문서 파일을 읽을 수 없습니다. 잠시 후 다시 시도해주세요."
          });
        }
      } else if (storagePath && typeof storagePath === "string") {
        // Firebase Storage에서 다운로드
        try {
          const bucket = getAdminStorage();
          if (!bucket) {
            console.error("[Document OCR] Firebase Storage bucket is not available");
            return res.status(500).json({
              status: "error",
              code: "DRIVE_OCR_FAILED",
              message: "스토리지 연결을 초기화할 수 없습니다. 잠시 후 다시 시도해주세요."
            });
          }
          const storageFile = bucket.file(storagePath);
          const [exists] = await storageFile.exists();
          if (!exists) {
            return res.status(404).json({
              status: "error",
              code: "DRIVE_OCR_FAILED",
              message: "요청한 스토리지 파일을 찾을 수 없습니다."
            });
          }
          const [metadata] = await storageFile.getMetadata();
          fileSize = Number(metadata.size || 0);
          detectedMimeType = metadata.contentType || "";
          const [downloadedBuf] = await storageFile.download();
          fileBuffer = downloadedBuf;
        } catch (storageErr: any) {
          console.error("[Document OCR] Storage file fetch error:", storageErr?.message || storageErr);
          return res.status(500).json({
            status: "error",
            code: "DRIVE_OCR_FAILED",
            message: "문서 파일을 가져오지 못했습니다. 잠시 후 다시 시도해주세요."
          });
        }
      } else {
        return res.status(400).json({
          status: "error",
          code: "DRIVE_OCR_FAILED",
          message: "전송된 파일 또는 스토리지 파일 경로가 없습니다."
        });
      }

      if (!fileBuffer || fileBuffer.length === 0) {
        return res.status(400).json({
          status: "error",
          code: "DRIVE_OCR_FAILED",
          message: "파일 내용이 비어 있습니다."
        });
      }

      // 2. 파일 크기 검증 (10MB 이하)
      const MAX_SIZE = 10 * 1024 * 1024; // 10MB
      if (fileBuffer.length > MAX_SIZE || fileSize > MAX_SIZE) {
        return res.status(400).json({
          status: "error",
          code: "FILE_TOO_LARGE",
          message: "파일 크기는 10MB 이하여야 합니다."
        });
      }

      // 지원 확장자 및 MIME 형식 검증
      const lowerName = originalFilename.toLowerCase();
      const isJpg = lowerName.endsWith(".jpg") || lowerName.endsWith(".jpeg") || detectedMimeType.includes("jpeg") || detectedMimeType.includes("jpg");
      const isPng = lowerName.endsWith(".png") || detectedMimeType.includes("png");
      const isPdf = lowerName.endsWith(".pdf") || detectedMimeType.includes("pdf");

      if (!isJpg && !isPng && !isPdf) {
        return res.status(400).json({
          status: "error",
          code: "UNSUPPORTED_FORMAT",
          message: "지원하지 않는 파일 형식입니다. JPG, PNG, PDF 형식만 지원됩니다."
        });
      }

      let uploadMimeType = "application/pdf";
      if (isJpg) uploadMimeType = "image/jpeg";
      else if (isPng) uploadMimeType = "image/png";

      // 지수 백오프 재시도 헬퍼
      const executeWithRetry = async <T>(operation: () => Promise<T>, maxRetries = 3): Promise<T> => {
        let attempt = 0;
        let delay = 500;
        while (true) {
          try {
            return await operation();
          } catch (err: any) {
            attempt++;
            const status = err?.status || err?.response?.status;
            const isRetryable = status === 429 || (status >= 500 && status < 600) || err?.code === 'ECONNRESET' || err?.code === 'ETIMEDOUT';
            if (attempt >= maxRetries || !isRetryable) {
              throw err;
            }
            await new Promise((resolve) => setTimeout(resolve, delay));
            delay *= 2;
          }
        }
      };

      const client = getOAuth2Client();
      const drive = google.drive({ version: "v3", auth: client });

      // 3. Google Drive API로 파일을 임시 Google 문서로 변환하면서 OCR 언어를 'ko'로 지정
      const createRes = await executeWithRetry(() => {
        return drive.files.create({
          requestBody: {
            name: `temp_ocr_${Date.now()}`,
            mimeType: "application/vnd.google-apps.document",
          },
          media: {
            mimeType: uploadMimeType,
            body: Readable.from([fileBuffer!]),
          },
          ocrLanguage: "ko",
          fields: "id, name",
        });
      });

      if (!createRes.data.id) {
        throw new Error("Google Drive OCR document creation did not return file ID");
      }

      createdDriveDocId = createRes.data.id;

      // 4. 변환된 Google 문서를 text/plain으로 내보내 OCR 원문 추출
      const exportRes = await executeWithRetry(() => {
        return drive.files.export(
          {
            fileId: createdDriveDocId!,
            mimeType: "text/plain",
          },
          { responseType: "text" }
        );
      });

      const extractedText = typeof exportRes.data === "string" ? exportRes.data : String(exportRes.data || "");

      // 6. 추출된 원문을 JSON으로 반환
      return res.json({
        status: "ok",
        text: extractedText.trim()
      });

    } catch (error: any) {
      console.error("[Document OCR] Process error occurred");
      return res.status(500).json({
        status: "error",
        code: "DRIVE_OCR_FAILED",
        message: "문서를 인식하지 못했습니다. 잠시 후 다시 시도해주세요."
      });
    } finally {
      // 5. 성공 여부와 관계없이 finally에서 임시 Google 문서 및 로컬 임시파일 삭제
      if (createdDriveDocId) {
        try {
          const client = getOAuth2Client();
          const drive = google.drive({ version: "v3", auth: client });
          await drive.files.delete({ fileId: createdDriveDocId });
        } catch (cleanupDriveErr) {
          console.error("[Document OCR] Failed to delete temp drive document");
        }
      }

      if (uploadedTempPath) {
        fs.unlink(uploadedTempPath, (unlinkErr) => {
          if (unlinkErr) {
            console.error("[Document OCR] Temp local file deletion error");
          }
        });
      }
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

const fetchDirectHtmlWithRetry = async (
  url: string,
  options: { timeoutMs?: number; referer?: string; validate?: (html: string) => boolean; label: string }
): Promise<string | null> => {
  const timeoutMs = options.timeoutMs ?? 12000;
  const headers: Record<string, string> = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
    'Accept-Language': 'ko-KR,ko;q=0.9,en-US;q=0.8,en;q=0.7',
    'Cache-Control': 'no-cache',
    'Pragma': 'no-cache',
  };
  if (options.referer) {
    headers.Referer = options.referer;
  }

  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await axios.get(url, { headers, timeout: timeoutMs, responseType: 'text' });
      if (res.status === 200 && typeof res.data === 'string') {
        if (!options.validate || options.validate(res.data)) {
          return res.data;
        }
      }
    } catch (err: any) {
      console.warn(`[${options.label}] Direct fetch attempt ${attempt} failed:`, err?.message || err);
    }
    if (attempt < 2) {
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
  }
  return null;
};

const fetchHikoreaNotices = async () => {
  const timestampBuster = new Date().getTime();
  const targetUrl = `https://www.hikorea.go.kr/board/BoardListR.pt?BBS_SEQ=1&BBS_GB_CD=1&_=${timestampBuster}`;
  const data = await fetchDirectHtmlWithRetry(targetUrl, {
    timeoutMs: 12000,
    validate: (html) => html.includes('table'),
    label: 'HiKorea Notices',
  });

  if (!data) {
    console.error("Direct fetch (with retry) failed to retrieve HiKorea notices");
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

      // Fetch manuals directly from the detail page attachment list (1 retry on failure)
      const manualsUrl = 'https://www.hikorea.go.kr/board/BoardNtcDetailR.pt?BBS_SEQ=1&BBS_GB_CD=BS10&NTCCTT_SEQ=1062&page=1';
      const manualsData = await fetchDirectHtmlWithRetry(manualsUrl, {
        timeoutMs: 12000,
        referer: 'https://www.hikorea.go.kr/board/BoardListR.pt?BBS_SEQ=1&BBS_GB_CD=1',
        validate: (html) => html.length > 500,
        label: 'HiKorea Manuals',
      });

      if (manualsData) {
        const $m = cheerio.load(manualsData);
        const manuals: any[] = [];
        const fileExtRegex = /\.(hwpx?|pdf|docx?|xlsx?|pptx?|zip|csv|txt)(\b|$)/i;
        const ignoredLabels = new Set(['다운로드', '미리보기', '바로보기', '보기', '닫기', '목록', '이전', '다음', '저장', '인쇄']);
        const seen = new Set<string>();

        const collectFrom = (links: any) => {
          links.each((_: number, el: any) => {
            const clone = $m(el).clone();
            clone.find('.sound_only, .sr-only, .blind, .hidden, img, svg').remove();
            const t = clone.text().replace(/\s+/g, ' ').trim()
              .replace(/\s*[\[(]\s*[\d.,]+\s*(?:bytes?|kb|mb|gb)\s*[\])]\s*$/i, '').trim();
            const o = $m(el).attr('onclick') || '';
            const h = $m(el).attr('href') || '';
            if (!t || t.length < 3 || ignoredLabels.has(t) || /^[\d.,]+\s*(?:bytes?|kb|mb|gb)$/i.test(t)) return;
            const isFile = fileExtRegex.test(t) || /(?:filedown|download|fn_file|atchfile|board_file|file_down|fileview|fn_down)/i.test(`${o} ${h}`);
            if (isFile && !seen.has(t)) {
              seen.add(t);
              manuals.push({ title: t, link: manualsUrl });
            }
          });
        };

        const attachmentAreas: any[] = [];
        $m('th, dt').each((_, el) => {
          if (/첨부/.test($m(el).text())) {
            const next = $m(el).next('td, dd');
            if (next.length > 0) attachmentAreas.push(next);
          }
        });
        if (attachmentAreas.length === 0) {
          $m('.file_area, .board_file, .atch_file, .attach_file, .attach, .fileList, .file_list, .bbs_file').each((_, el) => {
            attachmentAreas.push($m(el));
          });
        }
        attachmentAreas.forEach((area) => collectFrom(area.find('a')));
        if (manuals.length === 0) {
          collectFrom($m('a'));
        }

        if (manuals.length > 0) {
          cachedHikoreaManuals = manuals;
          console.log("Successfully fetched manuals:", manuals.length);
        } else {
          console.log("No manuals found in the fetched page.");
        }
      } else {
        console.warn("Could not fetch manuals data directly, keeping current cache");
      }

      lastHikoreaFetchTime = Date.now();
      saveHikoreaCache();
      console.log("Successfully fetched and cached HiKorea notices and manuals");
    } else {
      console.error("No notice items parsed from the page");
    }
  } catch (error: any) {
    console.error("Error parsing/fetching HiKorea notices:", error.message);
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

function isBlockedIpAddress(ip: string): boolean {
  const normalized = ip.toLowerCase();
  if (normalized === "::1" || normalized === "0.0.0.0") return true;
  if (normalized.startsWith("fe80:") || normalized.startsWith("fc") || normalized.startsWith("fd")) return true;
  const v4 = normalized.startsWith("::ffff:") ? normalized.slice(7) : normalized;
  if (net.isIP(v4) !== 4) {
    return net.isIP(normalized) === 0;
  }
  const parts = v4.split(".").map((n) => parseInt(n, 10));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

async function isSafeExternalJobUrl(rawUrl: string): Promise<boolean> {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
    const host = parsed.hostname.toLowerCase();
    if (!host || host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) {
      return false;
    }
    if (net.isIP(host) !== 0) {
      return !isBlockedIpAddress(host);
    }
    const resolved = await dns.lookup(host, { all: true });
    if (!resolved.length) return false;
    return resolved.every((entry) => !isBlockedIpAddress(entry.address));
  } catch {
    return false;
  }
}

app.get("/api/job-contact", async (req, res) => {
  try {
    const url = req.query.url;
    if (!url || typeof url !== 'string') return res.json({ contact: '', address: '' });

    const isSafe = await isSafeExternalJobUrl(url);
    if (!isSafe) {
      return res.status(400).json({ error: '허용되지 않는 URL입니다.' });
    }
    
    const cached = jobContactCache.get(url);
    if (cached && (Date.now() - cached.timestamp < CACHE_TTL_MS)) {
      return res.json(cached.data);
    }

    // fetch the page (with redirect limit and SSRF guard)
    const response = await axios.get(url, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      timeout: 12000,
      maxRedirects: 3,
      beforeRedirect: (options: any) => {
        const nextHost = String(options?.hostname || "").toLowerCase();
        if (!nextHost || nextHost === "localhost" || (net.isIP(nextHost) !== 0 && isBlockedIpAddress(nextHost))) {
          throw new Error("Blocked redirect target");
        }
      },
    });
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

    jobContactCache.set(url, { data: result, timestamp: Date.now() });
    
    return res.json(result);
  } catch (error) {
    return res.json({ contact: '상세 링크 참조', address: '상세 링크 참조' });
  }
});

app.get("/api/jobs", async (req, res) => {
  try {
    const page = Number(req.query.page) || 1;
    const search = String(req.query.search || "").toLowerCase();
    
    const db = getAdminDb();
    if (!db) {
      throw new Error("Firestore Admin SDK not initialized");
    }

    const jobsSnapshot = await db.collection("jobs")
      .orderBy("createdAt", "desc")
      .get();
      
    let list = jobsSnapshot.docs.map((doc: any) => ({
      id: doc.id,
      ...doc.data()
    }));
    
    if (search) {
      list = list.filter((j: any) => 
        (j.title && j.title.toLowerCase().includes(search)) || 
        (j.company && j.company.toLowerCase().includes(search)) ||
        (j.description && j.description.toLowerCase().includes(search)) ||
        (j.tags && j.tags.some((t: string) => t.toLowerCase().includes(search)))
      );
    }
    
    const limit = 10;
    const start = (page - 1) * limit;
    const paginated = list.slice(start, start + limit);
    const hasNextPage = list.length > start + limit;
    
    res.json({ jobs: paginated, hasNextPage });
  } catch (error) {
    console.error("Failed to fetch jobs:", error);
    res.status(500).json({ error: "Failed to fetch jobs" });
  }
});

app.get("/api/hikorea-notices", async (req, res) => {
  try {
    await hikoreaNoticesHandler(req, res);
  } catch (err: any) {
    console.error("[server] /api/hikorea-notices handler error:", err);
    if (!res.headersSent) {
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.status(200).json({
        notices: [],
        manuals: [],
        noticesUpdated: false,
        manualsUpdated: false,
        lastFetchTime: null,
        lastCheckedAt: Date.now(),
        lastError: err?.message || "하이코리아 정보를 불러오지 못했습니다.",
        stale: true,
      });
    }
  }
});



app.post("/api/auth/claim-staff-profile", async (req, res) => {
  await claimStaffProfileHandler(req, res);
});

app.post("/api/entity-sync", async (req, res) => {
  await entitySyncHandler(req, res);
});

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

// Fallback for unknown /api/* endpoints
app.all("/api/*all", (req, res) => {
  res.status(404).json({
    success: false,
    error: "API_NOT_FOUND",
    path: req.originalUrl || req.url,
  });
});

// Global Error Handling Middleware to guarantee JSON response format for all server errors
app.use((err: any, req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error("[Global Error Handler]", err);
  if (res.headersSent) {
    return _next(err);
  }
  res.status(err.status || 500).json({
    success: false,
    error: err.message || "Internal Server Error",
    status: "error"
  });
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

