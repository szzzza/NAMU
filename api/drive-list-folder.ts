import type { IncomingMessage, ServerResponse } from "http";
import { google } from "googleapis";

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

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  if (req.method !== "GET" && req.method !== "POST") {
    res.statusCode = 405;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ error: "Method not allowed. Use GET or POST." }));
    return;
  }

  try {
    const url = req.url || "";
    const match = url.match(/\/api\/drive-list-folder\/([^?]+)/);
    let folderId = match ? match[1] : "";

    if (!folderId) {
      const urlObj = new URL(url, "http://localhost");
      folderId = urlObj.searchParams.get("folderId") || "";
    }

    if (!folderId) {
      // Try body
      let bodyStr = "";
      await new Promise<void>((resolve) => {
        req.on("data", (chunk) => {
          bodyStr += chunk;
        });
        req.on("end", () => {
          resolve();
        });
      });
      if (bodyStr) {
        try {
          const body = JSON.parse(bodyStr);
          folderId = body.folderId || "";
        } catch (e) {}
      }
    }

    if (!folderId) {
      res.statusCode = 400;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ error: "Missing folderId" }));
      return;
    }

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

    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ files: response.data.files || [] }));
  } catch (error: any) {
    console.error("[drive-list-folder] Error:", error?.response?.data || error?.message || error);
    const message = error?.response?.data?.error?.message || error?.message || "Failed to list folder files";
    res.statusCode = error?.response?.status || 500;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ error: message }));
  }
}
