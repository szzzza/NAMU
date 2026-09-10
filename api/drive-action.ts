import type { IncomingMessage, ServerResponse } from "http";

const cleanEnv = (val?: string) =>
  val?.trim().replace(/^"|"$/g, "").replace(/^'|'$/g, "");

function getOAuth2Client(googleObj: any) {
  const adminClientId = cleanEnv(process.env.ADMIN_GOOGLE_CLIENT_ID);
  const adminClientSecret = cleanEnv(process.env.ADMIN_GOOGLE_CLIENT_SECRET);
  const adminRefreshToken = cleanEnv(process.env.ADMIN_GOOGLE_REFRESH_TOKEN);

  if (!adminClientId || !adminClientSecret || !adminRefreshToken) {
    return null;
  }
  const client = new googleObj.auth.OAuth2(
    adminClientId,
    adminClientSecret,
    cleanEnv(process.env.APP_URL) || "https://developers.google.com/oauthplayground"
  );
  client.setCredentials({ refresh_token: adminRefreshToken });
  return client;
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
  res.setHeader("Content-Type", "application/json; charset=utf-8");

  try {
    const urlObj = new URL(req.url || "", "http://localhost");
    let body: any = {};
    if (req.method === "POST") {
      body = await parseBody(req);
    }

    const action = (
      body.action ||
      urlObj.searchParams.get("action") ||
      (req.method === "GET" && !urlObj.searchParams.get("folderId") ? "STATUS" : "")
    ).toUpperCase();

    const { google } = await import("googleapis");
    const client = getOAuth2Client(google);

    // 1. STATUS
    if (action === "STATUS") {
      if (!client) {
        res.statusCode = 200;
        res.end(JSON.stringify({ connected: false, reason: "credentials_missing" }));
        return;
      }
      try {
        const token = await client.getAccessToken();
        res.statusCode = 200;
        res.end(JSON.stringify({ connected: !!token.token }));
      } catch (e: any) {
        console.warn("[drive-action] Drive status check failed:", e?.message);
        res.statusCode = 200;
        res.end(JSON.stringify({ connected: false, error: e?.message }));
      }
      return;
    }

    if (!client) {
      res.statusCode = 500;
      res.end(
        JSON.stringify({
          error: "Admin Google Drive credentials are not fully configured in environment variables.",
        })
      );
      return;
    }

    const drive = google.drive({ version: "v3", auth: client });

    // 2. LIST_FOLDER
    if (action === "LIST_FOLDER" || urlObj.searchParams.get("folderId") || body.folderId) {
      const folderId =
        body.folderId ||
        urlObj.searchParams.get("folderId") ||
        (req.url?.match(/\/api\/drive-(?:action|list-folder)\/([^?]+)/)?.[1] ?? "");

      if (!folderId) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: "Missing folderId" }));
        return;
      }

      const response = await drive.files.list({
        q: `'${folderId}' in parents and trashed = false`,
        fields: "files(id, name, mimeType, size, webViewLink, modifiedTime, parents)",
        pageSize: 1000,
        includeItemsFromAllDrives: true,
        supportsAllDrives: true,
        corpora: "allDrives",
      });

      res.statusCode = 200;
      res.end(JSON.stringify({ files: response.data.files || [] }));
      return;
    }

    // 3. TRASH
    if (action === "TRASH" || urlObj.searchParams.get("fileId") || body.fileId) {
      const fileId =
        body.fileId ||
        urlObj.searchParams.get("fileId") ||
        (req.url?.match(/\/api\/drive-(?:action|trash)\/([^?]+)/)?.[1] ?? "");

      if (!fileId) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: "Missing fileId" }));
        return;
      }

      try {
        await drive.files.update({
          fileId,
          requestBody: { trashed: true },
        });

        res.statusCode = 200;
        res.end(JSON.stringify({ success: true }));
      } catch (trashErr: any) {
        if (trashErr?.response?.status === 404 || trashErr?.status === 404) {
          res.statusCode = 200;
          res.end(JSON.stringify({ success: true, message: "File already not found or trashed" }));
          return;
        }
        throw trashErr;
      }
      return;
    }

    res.statusCode = 400;
    res.end(JSON.stringify({ error: `Unknown or missing action: ${action}` }));
  } catch (error: any) {
    console.error("[drive-action] Error:", error?.response?.data || error?.message || error);
    const message = error?.response?.data?.error?.message || error?.message || "Drive action failed";
    res.statusCode = error?.response?.status || 500;
    res.end(JSON.stringify({ error: message }));
  }
}
