import type { IncomingMessage, ServerResponse } from "http";

export default async function handler(req: IncomingMessage, res: ServerResponse) {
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
}
