import { GoogleGenAI } from "@google/genai";
import { processMultiEngineOcr } from "../../server/services/multiEngineOcrService.ts";

export default async function handler(req: any, res: any) {
  // Allow JSON responses always
  res.setHeader("Content-Type", "application/json; charset=utf-8");

  if (req.method === "OPTIONS") {
    return res.status(200).json({ success: true });
  }

  if (req.method !== "POST") {
    return res.status(405).json({
      success: false,
      error: "Method Not Allowed",
      message: "POST 요청만 허용됩니다."
    });
  }

  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
    const { imageBase64, engineMode = "ai_lite" } = body;

    if (!imageBase64) {
      return res.status(400).json({
        success: false,
        error: "Missing imageBase64 parameter",
        message: "이미지 데이터(imageBase64)가 전송되지 않았습니다."
      });
    }

    const isGeminiRequired = engineMode === "ai_lite" || engineMode === "ai_precise";
    const apiKey = process.env.GEMINI_API_KEY;

    if (isGeminiRequired && !apiKey) {
      return res.status(200).json({
        success: false,
        error: "GEMINI_API_KEY is not configured",
        message: "Vercel 환경변수에 GEMINI_API_KEY가 설정되어 있지 않습니다. Vercel 대시보드에서 GEMINI_API_KEY 환경변수를 추가해 주세요."
      });
    }

    const ai = apiKey ? new GoogleGenAI({ apiKey }) : null;

    const result = await processMultiEngineOcr(
      engineMode as any,
      imageBase64,
      ai,
      () => {
        throw new Error("Google Drive OAuth 는 이 엔드포인트에서 지원되지 않습니다.");
      },
      () => {
        throw new Error("Google Drive 클라이언트는 이 엔드포인트에서 지원되지 않습니다.");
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
      error: err?.message || "OCR 처리 중 서버 오류가 발생했습니다.",
      message: err?.message || "초고속 AI OCR 실행 실패"
    });
  }
}
