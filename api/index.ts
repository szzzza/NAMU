import type { IncomingMessage, ServerResponse } from "http";

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const url = req.url || "";

  // 1. Health check / Root API status
  if (url === "/api" || url === "/api/" || url.startsWith("/api/health")) {
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(
      JSON.stringify({
        success: true,
        service: "namu-admin-api",
        timestamp: new Date().toISOString(),
        platform: "vercel-serverless",
      })
    );
    return;
  }

  // 2. Client Google OAuth config
  if (url.startsWith("/api/config")) {
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(
      JSON.stringify({
        googleClientId:
          process.env.VITE_GOOGLE_CLIENT_ID ||
          process.env.ADMIN_GOOGLE_CLIENT_ID ||
          "",
      })
    );
    return;
  }

  // 3. Fallback for unknown /api/* endpoints
  res.statusCode = 404;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(
    JSON.stringify({
      success: false,
      error: "API_NOT_FOUND",
      path: req.url,
    })
  );
}
