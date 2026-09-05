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
  if (req.method !== "POST") {
    res.statusCode = 405;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ error: "Method not allowed. Use POST." }));
    return;
  }

  try {
    const url = req.url || "";
    // Extracts fileId from /api/drive-trash/fileId or /api/drive-trash?fileId=...
    const match = url.match(/\/api\/drive-trash\/([^?]+)/);
    let fileId = match ? match[1] : "";

    if (!fileId) {
      const urlObj = new URL(url, "http://localhost");
      fileId = urlObj.searchParams.get("fileId") || "";
    }

    if (!fileId) {
      res.statusCode = 400;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ error: "Missing fileId" }));
      return;
    }

    const client = getOAuth2Client();
    const drive = google.drive({ version: "v3", auth: client });

    await drive.files.update({
      fileId,
      requestBody: { trashed: true },
    });

    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ success: true }));
  } catch (error: any) {
    if (error?.response?.status === 404 || error?.status === 404) {
      res.statusCode = 200;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ success: true, message: "File already not found or trashed" }));
      return;
    }
    console.error("[drive-trash] Error:", error?.response?.data || error?.message || error);
    const message = error?.response?.data?.error?.message || error?.message || "Failed to trash drive file";
    res.statusCode = error?.response?.status || 500;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ error: message }));
  }
}
