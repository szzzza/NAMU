import type { IncomingMessage, ServerResponse } from "http";

let cachedApp: any = null;
let bootError: any = null;

async function getHandler() {
  if (cachedApp) return cachedApp;
  if (bootError) throw bootError;

  try {
    const serverModule = await import("../server.ts");
    cachedApp = serverModule.default || serverModule.appHandler || serverModule;
    return cachedApp;
  } catch (err: any) {
    console.error("[Vercel Handler Init Error]:", err);
    bootError = err;
    throw err;
  }
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    const app = await getHandler();
    return app(req, res);
  } catch (error: any) {
    console.error("[Vercel Invocation Crash]:", error);
    if (res && !res.headersSent) {
      res.statusCode = 500;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(
        JSON.stringify({
          success: false,
          error: "FUNCTION_BOOT_ERROR",
          message: error?.message || "서버리스 함수 로드 중 에러가 발생했습니다.",
          stack: error?.stack || String(error),
        })
      );
    }
  }
}


