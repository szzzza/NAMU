import type { IncomingMessage, ServerResponse } from "http";
import { URL } from "url";
import { google } from "googleapis";

const cleanEnv = (val?: string) =>
  val?.trim().replace(/^"|"$/g, "").replace(/^'|'$/g, "");

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  if (process.env.NODE_ENV === "production" && process.env.ALLOW_DRIVE_OAUTH_SETUP !== "true") {
    res.statusCode = 403;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(
      JSON.stringify({
        success: false,
        code: "FORBIDDEN",
        error: "OAuth 설정 경로가 비활성화되어 있습니다.",
      })
    );
    return;
  }

  const host = (req.headers["x-forwarded-host"] as string) || req.headers.host || "localhost:3000";
  const proto = (req.headers["x-forwarded-proto"] as string) || "https";
  const appUrl = (cleanEnv(process.env.APP_URL) || `${proto}://${host}`).replace(/\/$/, "");
  const redirectUri = `${appUrl}/api/auth/google/callback`;

  const rawOriginalUrl = (req as any).originalUrl || req.url || "/";
  const fullUrl = new URL(req.url || "/", `${proto}://${host}`);
  const rawPath = rawOriginalUrl.split("?")[0].replace(/\/+$/, "");
  const mode = fullUrl.searchParams.get("mode");
  const isStartFlow =
    mode === "start" ||
    (rawPath === "/api/auth/google" &&
      !fullUrl.searchParams.has("code") &&
      !fullUrl.searchParams.has("error"));

  // --- Start Flow: GET /api/auth/google ---
  if (isStartFlow) {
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

      const oauth2Client = new google.auth.OAuth2(clientId, clientSecret, redirectUri);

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
      return;
    } catch (error: any) {
      console.error("[Google Auth Error]", error);
      res.statusCode = 500;
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.end(`Google Auth Error: ${error?.message || error}`);
      return;
    }
  }

  // --- Callback Flow: GET /api/auth/google/callback ---
  try {
    const code = fullUrl.searchParams.get("code");
    const error = fullUrl.searchParams.get("error");

    if (error) {
      res.statusCode = 400;
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.end(`OAuth Error: ${error}`);
      return;
    }

    const clientId = cleanEnv(process.env.ADMIN_GOOGLE_CLIENT_ID);
    const clientSecret = cleanEnv(process.env.ADMIN_GOOGLE_CLIENT_SECRET);

    if (!clientId || !clientSecret) {
      res.statusCode = 400;
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.end(
        "Google Client credentials (ADMIN_GOOGLE_CLIENT_ID, ADMIN_GOOGLE_CLIENT_SECRET) missing"
      );
      return;
    }

    if (!code) {
      res.statusCode = 400;
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.end("Missing authorization code in callback");
      return;
    }

    const oauth2Client = new google.auth.OAuth2(clientId, clientSecret, redirectUri);

    const { tokens } = await oauth2Client.getToken(code);
    const refreshToken = tokens.refresh_token;

    if (!refreshToken) {
      res.statusCode = 200;
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.end(`
        <!DOCTYPE html>
        <html>
          <head>
            <meta charset="utf-8">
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
              <p>해결 방법: <a href="https://myaccount.google.com/connections" target="_blank" rel="noreferrer">Google 계정 연결 관리</a> 페이지로 이동하여 이 앱의 권한(앱 이름 또는 프로젝트 이름)을 <b>삭제(액세스 권한 정리)</b>하신 후, 아래 버튼을 눌러 처음부터 동의 화면을 다시 진행해 주세요.</p>
              <a href="/api/auth/google" class="btn">구글 로그인 다시 시도하기</a>
            </div>
          </body>
        </html>
      `);
      return;
    }

    const safeRefreshToken = escapeHtml(refreshToken);

    res.statusCode = 200;
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.end(`
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8">
          <title>Google Drive 연동 성공!</title>
          <style>
            body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; padding: 40px; background: #f9fafb; color: #111827; }
            .card { max-width: 650px; margin: 0 auto; background: white; padding: 32px; border-radius: 12px; box-shadow: 0 4px 6px rgba(0,0,0,0.05); border: 1px solid #e5e7eb; }
            h1 { color: #059669; font-size: 24px; margin-top: 0; }
            p { line-height: 1.6; color: #4b5563; }
            .token-box { background: #f3f4f6; padding: 16px; border-radius: 8px; border: 1px solid #e5e7eb; font-family: monospace; font-size: 14px; word-break: break-all; margin: 20px 0; user-select: all; }
            .alert-box { background: #eff6ff; border-left: 4px solid #2563eb; padding: 16px; margin: 20px 0; border-radius: 0 8px 8px 0; }
            .alert-title { font-weight: bold; color: #1e40af; margin-bottom: 4px; }
            .footer-text { font-size: 13px; color: #9ca3af; margin-top: 30px; border-top: 1px solid #f3f4f6; padding-top: 15px; }
          </style>
        </head>
        <body>
          <div class="card">
            <h1>🎉 Google Drive 인증 완료!</h1>
            <p>성공적으로 Google 계정 인증에 성공하였습니다. 아래의 <b>Refresh Token</b>을 복사하여 Vercel의 Environment Variables에 등록해 주세요.</p>
            
            <div class="alert-box">
              <div class="alert-title">복사할 토큰 (Refresh Token)</div>
              <div class="token-box">${safeRefreshToken}</div>
            </div>

            <p><b>다음 단계를 완료하세요:</b></p>
            <ol style="line-height: 1.8; color: #4b5563;">
              <li>위 상자 안의 <b>토큰을 전체 복사</b>합니다.</li>
              <li>Vercel 대시보드 → <b>Settings → Environment Variables</b>로 이동합니다.</li>
              <li>새로운 변수로 <code>ADMIN_GOOGLE_REFRESH_TOKEN</code>을(를) 만들고, 복사한 토큰을 값으로 입력합니다.</li>
              <li><b>Deployments → Redeploy</b>를 실행하면 모든 Google Drive 기능이 연동됩니다!</li>
            </ol>
            
            <p class="footer-text">안전을 위해 이 토큰은 다른 사람에게 절대 공유하지 마세요.</p>
          </div>
        </body>
      </html>
    `);
  } catch (err: any) {
    console.error("[Google OAuth Callback Error]", err);
    res.statusCode = 500;
    res.setHeader("Content-Type", "text/plain; charset=utf-8");
    res.end(`토큰 교환 실패: ${err?.message || err}`);
  }
}
