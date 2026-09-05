import type { IncomingMessage, ServerResponse } from "http";
import { google } from "googleapis";
import axios from "axios";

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
    const { folderId, filename, contentType, fileSize, origin } = body;

    if (!folderId || !filename) {
      res.statusCode = 400;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ error: "Missing folderId or filename" }));
      return;
    }

    const client = getOAuth2Client();
    const tokenRes = await client.getAccessToken();
    if (!tokenRes || !tokenRes.token) {
      throw new Error("Failed to acquire access token from refresh token");
    }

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
          "X-Upload-Content-Length": (fileSize || 0).toString(),
          "Content-Type": "application/json; charset=UTF-8",
          Origin: origin || "",
        },
      }
    );

    const uploadUrl = sessionRes.headers.location;
    if (!uploadUrl) {
      throw new Error("Google did not return an upload URL");
    }

    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ uploadUrl }));
  } catch (error: any) {
    console.error("[drive-upload-session] Error:", error?.response?.data || error?.message || error);
    const message = error?.response?.data?.error?.message || error?.message || "Unknown Drive error";
    res.statusCode = error?.response?.status || 500;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ error: message }));
  }
}
