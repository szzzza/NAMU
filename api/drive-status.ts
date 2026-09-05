import type { IncomingMessage, ServerResponse } from "http";
import { google } from "googleapis";

const cleanEnv = (val?: string) =>
  val?.trim().replace(/^"|"$/g, "").replace(/^'|'$/g, "");

function getOAuth2Client() {
  const adminClientId = cleanEnv(process.env.ADMIN_GOOGLE_CLIENT_ID);
  const adminClientSecret = cleanEnv(process.env.ADMIN_GOOGLE_CLIENT_SECRET);
  const adminRefreshToken = cleanEnv(process.env.ADMIN_GOOGLE_REFRESH_TOKEN);

  if (!adminClientId || !adminClientSecret || !adminRefreshToken) {
    return null;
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
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  try {
    const client = getOAuth2Client();
    if (!client) {
      res.statusCode = 200;
      res.end(JSON.stringify({ connected: false, reason: "credentials_missing" }));
      return;
    }
    const token = await client.getAccessToken();
    res.statusCode = 200;
    res.end(JSON.stringify({ connected: !!token.token }));
  } catch (e: any) {
    console.warn("[drive-status] Drive status check failed:", e?.message);
    res.statusCode = 200;
    res.end(JSON.stringify({ connected: false, error: e?.message }));
  }
}
