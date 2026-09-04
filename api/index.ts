let app: any;

try {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  app = require("../server").default || require("../server");
} catch (bootErr: any) {
  console.error("[Vercel Boot Panic]", bootErr);
  app = (_req: any, res: any) => {
    if (res && typeof res.setHeader === "function") {
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.status(500).json({
        success: false,
        error: "SERVER_BOOT_FAILED",
        message: bootErr?.message || "Vercel Serverless 부팅 중 오류가 발생했습니다.",
        details: String(bootErr?.stack || bootErr)
      });
    }
  };
}

export default app;


