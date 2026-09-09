import type { IncomingMessage, ServerResponse } from "http";
import { getAdminDb } from "../server/firebaseAdmin.ts";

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

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  res.setHeader("Content-Type", "application/json; charset=utf-8");

  if (req.method !== "GET" && req.method !== "POST") {
    res.statusCode = 405;
    res.end(JSON.stringify({ error: "Method not allowed. Use GET or POST." }));
    return;
  }

  try {
    const db = getAdminDb();
    if (!db) {
      res.statusCode = 500;
      res.end(JSON.stringify({ error: "Firebase Admin Database is not initialized." }));
      return;
    }

    const docRef = db.collection("system_settings").doc("drive_sync");
    const docSnap = await docRef.get();

    if (docSnap.exists) {
      const existingData = docSnap.data() || {};
      if (existingData.pageToken) {
        res.statusCode = 200;
        res.end(
          JSON.stringify({
            success: true,
            reused: true,
            pageToken: existingData.pageToken,
            initializedAt: existingData.initializedAt,
            lastSyncAt: existingData.lastSyncAt,
            syncStatus: existingData.syncStatus || "READY",
          })
        );
        return;
      }
    }

    // No existing pageToken stored -> Fetch new startPageToken from Google Drive API
    const { google } = await import("googleapis");
    const client = getOAuth2Client(google);
    const drive = google.drive({ version: "v3", auth: client });

    const response = await drive.changes.getStartPageToken({
      supportsAllDrives: true,
    });

    const pageToken = response.data.startPageToken;

    if (!pageToken) {
      res.statusCode = 500;
      res.end(JSON.stringify({ error: "Failed to retrieve startPageToken from Google Drive API." }));
      return;
    }

    const now = new Date().toISOString();
    const syncData = {
      pageToken,
      initializedAt: now,
      lastSyncAt: now,
      syncStatus: "READY",
    };

    await docRef.set(syncData, { merge: true });

    res.statusCode = 200;
    res.end(
      JSON.stringify({
        success: true,
        reused: false,
        pageToken: syncData.pageToken,
        initializedAt: syncData.initializedAt,
        lastSyncAt: syncData.lastSyncAt,
        syncStatus: syncData.syncStatus,
      })
    );
  } catch (error: any) {
    console.error("[drive-changes-start-token] Error:", error?.response?.data || error?.message || error);
    const message = error?.response?.data?.error?.message || error?.message || "Unknown error";
    res.statusCode = error?.response?.status || 500;
    res.end(JSON.stringify({ error: message }));
  }
}
