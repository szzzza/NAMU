import type { IncomingMessage, ServerResponse } from "http";
import { google } from "googleapis";

const cleanEnv = (val?: string) =>
  val?.trim().replace(/^"|"$/g, "").replace(/^'|'$/g, "");

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  if (process.env.NODE_ENV === "production" && process.env.ALLOW_DRIVE_OAUTH_SETUP !== "true") {
    res.statusCode = 403;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ success: false, code: "FORBIDDEN", error: "OAuth 설정 경로가 비활성화되어 있습니다." }));
    return;
  }
  try {
    const clientId = cleanEnv(process.env.ADMIN_GOOGLE_CLIENT_ID);
    const clientSecret = cleanEnv(process.env.ADMIN_GOOGLE_CLIENT_SECRET);

    if (!clientId || !clientSecret) {
      res.statusCode = 400;
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.end(`
        <!DOCTYPE html>
        <html>
          <head>
            <meta charset="utf-8">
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
              <p>Google OAuth 인증을 진행하려면 Vercel 환경 변수(Environment Variables)에서 다음 두 변수를 설정해주셔야 합니다:</p>
              <ul style="line-height: 1.8;">
                <li><code>ADMIN_GOOGLE_CLIENT_ID</code></li>
                <li><code>ADMIN_GOOGLE_CLIENT_SECRET</code></li>
              </ul>
              <p>환경 변수를 설정 및 Redeploy한 후 이 페이지를 새로고침해주세요.</p>
            </div>
          </body>
        </html>
      `);
      return;
    }

    const host = req.headers["x-forwarded-host"] || req.headers.host || "localhost:3000";
    const proto = (req.headers["x-forwarded-proto"] as string) || "https";
    const appUrl = (cleanEnv(process.env.APP_URL) || `${proto}://${host}`).replace(/\/$/, "");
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
        "https://www.googleapis.com/auth/drive.metadata.readonly",
        "https://www.googleapis.com/auth/spreadsheets",
      ],
    });

    res.statusCode = 302;
    res.setHeader("Location", authUrl);
    res.end();
  } catch (error: any) {
    console.error("[Google Auth Error]", error);
    res.statusCode = 500;
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.end(`Google Auth Error: ${error?.message || error}`);
  }
}
