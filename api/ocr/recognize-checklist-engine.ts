import { GoogleGenAI } from "@google/genai";
import { processMultiEngineOcr } from "../../server/services/multiEngineOcrService.ts";

export default async function handler(req: any, res: any) {
  // Always return application/json
  res.setHeader("Content-Type", "application/json; charset=utf-8");

  if (req.method === "OPTIONS") {
    return res.status(200).json({ success: true });
  }

  if (req.method !== "POST") {
    return res.status(405).json({
      success: false,
      error: "Method Not Allowed"
    });
  }

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
    const { imageBase64, engineMode = "ai_lite" } = body;

    if (!imageBase64) {
      return res.status(400).json({
        success: false,
        error: "Missing imageBase64 parameter"
      });
    }

    const apiKey = process.env.GEMINI_API_KEY?.trim();

    // 초고속 AI OCR (ai_lite) 모드 실행 시 GEMINI_API_KEY 필수 검증
    if (!apiKey) {
      return res.status(200).json({
        success: false,
        error: "GEMINI_API_KEY is not configured"
      });
    }

    const ai = new GoogleGenAI({ apiKey });

    const result = await processMultiEngineOcr(
      engineMode as any,
      imageBase64,
      ai,
      () => {
        throw new Error("Google Drive OAuth is not supported in this isolated endpoint");
      },
      () => {
        throw new Error("Google Drive Client is not supported in this isolated endpoint");
      }
    );

    return res.status(200).json({
      success: true,
      ...result
    });
  } catch (err: any) {
    console.error("[Vercel OCR Handler Error]", err);
    return res.status(200).json({
      success: false,
      error: err?.message || "Internal Server Error during OCR processing"
    });
  }
}
