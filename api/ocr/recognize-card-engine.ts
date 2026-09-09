import { GEMINI_OCR_MODEL } from "../../server/ocrConfig.ts";

export default async function handler(req: any, res: any) {
  const startTime = Date.now();

  if (res && typeof res.setHeader === "function") {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
  }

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
    const { imageBase64, frontDataUrl, frontDataUrlRotated, backDataUrl, backDataUrlRotated, cardType = "alien_card" } = body;

    const imagesToProcess: string[] = [];
    if (frontDataUrl) imagesToProcess.push(frontDataUrl);
    if (frontDataUrlRotated) imagesToProcess.push(frontDataUrlRotated);
    if (backDataUrl) imagesToProcess.push(backDataUrl);
    if (backDataUrlRotated) imagesToProcess.push(backDataUrlRotated);
    if (imagesToProcess.length === 0 && imageBase64) imagesToProcess.push(imageBase64);

    if (imagesToProcess.length === 0) {
      return res.status(400).json({
        success: false,
        error: "Missing image parameters",
        message: "이미지 데이터가 전송되지 않았습니다."
      });
    }

    const apiKey = process.env.GEMINI_API_KEY?.trim();

    if (!apiKey) {
      return res.status(500).json({
        success: false,
        error: "GEMINI_API_KEY is not configured",
        message: "Vercel 환경변수에 GEMINI_API_KEY가 설정되어 있지 않습니다."
      });
    }

    const { GoogleGenAI } = await import("@google/genai");
    const ai = new GoogleGenAI({ apiKey });

    const prompt = `이 이미지는 대한민국 외국인등록증(Alien Registration Card) 또는 여권 이미지입니다.

[★ 최우선 핵심 지침: 이미지 회전 및 멀티 레이아웃 자동 인지 ★]
- 이미지가 **90도, 180도, 270도 회전(세로 방향)**되어 있거나 뒤집혀 있을 수 있습니다!
- 이미지 내 글자가 세로로 서 있거나 뒤집혀 있더라도, 회전 방향을 자동 감지하여 텍스트를 바르고 명확하게 읽으세요.
- 한 장의 이미지 내에 **앞면과 뒷면이 동시에 포함**되어 있을 수 있습니다. 양면의 모든 텍스트를 샅샅이 판독하세요.

[필수 항목별 정밀 파싱 규칙]
1. 성명 (fullName & fullNameKor):
   - 외국인등록증 앞면의 '성명' / 'Name' 항목에 기재된 영문 대문자 풀네임(fullName)과 한글 이름(fullNameKor)을 분리하여 읽으세요.
   - 영문과 한글이 병기되어 있는 경우 (예: "THAPA GOKUL (타파 고쿨)" 또는 "THAPA GOKUL 타파 고쿨"), 영문명은 'fullName'에, 한글명은 'fullNameKor'에 각각 나누어 저장하세요.
   - 한글명이 없는 경우 'fullNameKor'는 빈 문자열 ""로 설정하세요.
   - 무의미한 알파벳 반복(예: 'EEE')이나 노이즈는 무시하고, 실제 영문 이름 전체를 기재하세요.
2. 외국인등록번호 (registrationNumber):
   - 13자리 숫자로 구성된 외국인등록번호 (예: "950917-5220032").
3. 생년월일 (birthDate):
   - YYYY.MM.DD 형식 (예: "1995.09.17"). 외국인등록번호 앞 6자리(YYMMDD)와 뒷자리 첫 번째 성별 구분값(5,6,7,8)을 참조하여 정확한 연도(19xx 또는 20xx)를 자동 계산하세요.
4. 국적 (nationality):
   - 외국인등록증의 '국적/지역' / 'Country' 항목 (예: "NEPAL", "VIETNAM", "CHINA", "네팔" 등).
5. 성별 (gender):
   - 외국인등록번호 뒷자리 첫 번째 숫자(1,3,5,7 -> M/남성, 2,4,6,8 -> F/여성) 또는 성별 표기를 참조하여 "남성" 또는 "여성" 또는 "M"/"F".
6. 체류자격 (visaType):
   - 외국인등록증의 '체류자격' / 'Status of Stay' 항목 (예: "E-9", "E-7-4", "F-4", "H-2", "D-2" 등).
7. 발급일자 (issueDate):
   - 앞면 하단 발급일자 YYYY.MM.DD (예: "2023.07.17").
8. 체류기간 만료일 (stayEndDate / stayExpiryDate):
   - 뒷면에 도장/인쇄로 표기된 체류기간 중 가장 최근/마지막의 만료일자 YYYY.MM.DD (예: "2026.06.15").

[필수 추출 JSON 예시]
{
  "detectedSides": ["front", "back"],
  "hasFront": true,
  "hasBack": true,
  "fullName": "THAPA GOKUL",
  "fullNameKor": "타파 고쿨",
  "registrationNumber": "950917-5220032",
  "birthDate": "1995.09.17",
  "nationality": "NEPAL",
  "gender": "M",
  "visaType": "E-9",
  "issueDate": "2023.07.17",
  "stayExpiryDate": "2026.06.15",
  "stayPeriodTable": [
    "2023.07.14 ~ 2026.06.15 (확인)"
  ],
  "addressHistoryTable": [
    "2023.07.14 전라남도 강진군 도암면 해강로 880-7 (신고)"
  ]
}

응답은 마크다운 표기 없이 순수 JSON 객체만 반환하세요.`;

    const parts: any[] = [];
    for (const img of imagesToProcess) {
      if (!img || typeof img !== "string") continue;
      const match = img.match(/^data:(image\/[a-zA-Z0-9\+\-]+);base64,(.+)$/);
      if (match) {
        const mimeType = match[1] || "image/jpeg";
        const cleanBase64 = match[2];
        parts.push({ inlineData: { mimeType, data: cleanBase64 } });
      } else {
        const cleanBase64 = img.replace(/^data:image\/[a-zA-Z]+;base64,/, "");
        parts.push({ inlineData: { mimeType: "image/jpeg", data: cleanBase64 } });
      }
    }
    parts.push({ text: prompt });

    const modelUsed = GEMINI_OCR_MODEL;
    let rawJson = "";
    let callSucceeded = false;
    let lastErr: any = null;

    const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    const RETRY_DELAYS = [2000, 5000, 10000]; // 1차 실패 -> 2초, 2차 실패 -> 5초, 3차 실패 -> 10초
    const MAX_ADDITIONAL_RETRIES = 3;

    function extractHttpStatus(err: any): number {
      if (typeof err?.status === "number") return err.status;
      if (typeof err?.statusCode === "number") return err.statusCode;
      if (typeof err?.code === "number") return err.code;
      if (typeof err?.error?.code === "number") return err.error.code;

      const msg = String(err?.message || err || "");
      try {
        const jsonMatch = msg.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          const parsed = JSON.parse(jsonMatch[0]);
          if (typeof parsed?.error?.code === "number") return parsed.error.code;
          if (parsed?.error?.status === "UNAVAILABLE") return 503;
          if (parsed?.error?.status === "RESOURCE_EXHAUSTED") return 429;
        }
      } catch {}

      if (msg.includes("503") || msg.includes("UNAVAILABLE") || msg.includes("high demand") || msg.includes("overloaded")) {
        return 503;
      }
      if (msg.includes("429") || msg.includes("RESOURCE_EXHAUSTED") || msg.includes("quota") || msg.includes("rate limit") || msg.includes("Too Many Requests")) {
        return 429;
      }
      const match = msg.match(/\b([45]\d{2})\b/);
      if (match) {
        return parseInt(match[1], 10);
      }
      return 500;
    }

    console.log(`[Card OCR] Processing with model: ${modelUsed}`);

    let attempt = 0;
    while (attempt <= MAX_ADDITIONAL_RETRIES) {
      attempt++;
      try {
        const response = await ai.models.generateContent({
          model: modelUsed,
          contents: [
            {
              role: "user",
              parts,
            },
          ],
          config: {
            responseMimeType: "application/json",
          },
        });

        rawJson = (response.text || "").trim();
        if (rawJson) {
          callSucceeded = true;
          console.log(`[Card OCR] Success with model: ${modelUsed} (attempt ${attempt})`);
          break;
        }
      } catch (err: any) {
        lastErr = err;
        const status = extractHttpStatus(err);
        console.warn(`attempt: ${attempt}, status: ${status}, model: ${modelUsed}`);

        // 4xx 일반 오류는 재시도하지 말 것 (429 제외)
        if (status >= 400 && status < 500 && status !== 429) {
          break;
        }

        // 503 UNAVAILABLE 또는 429 RESOURCE_EXHAUSTED 발생 시에만 자동 재시도
        const isRetryable = status === 503 || status === 429;
        if (!isRetryable) {
          break;
        }

        // 최대 3회 추가 시도 (1차 실패 -> 2초, 2차 실패 -> 5초, 3차 실패 -> 10초)
        if (attempt <= MAX_ADDITIONAL_RETRIES) {
          const waitMs = RETRY_DELAYS[attempt - 1] ?? 10000;
          await delay(waitMs);
          continue;
        }
        break;
      }
    }

    if (!callSucceeded) {
      const rawErrMsg = lastErr?.message || "신분증 초고속 AI OCR 실행 실패";
      let userFriendlyMsg = rawErrMsg;
      try {
        if (rawErrMsg.includes("{") && rawErrMsg.includes("}")) {
          const parsed = JSON.parse(rawErrMsg);
          if (parsed?.error?.message) {
            userFriendlyMsg = parsed.error.message;
          }
        }
      } catch {
        // keep userFriendlyMsg
      }

      if (userFriendlyMsg.includes("503") || userFriendlyMsg.includes("UNAVAILABLE") || userFriendlyMsg.includes("high demand")) {
        userFriendlyMsg = "Google AI 서버에 일시적인 사용량 급증(503)이 발생했습니다. 잠시 후 다시 시도해 주세요.";
      }

      return res.status(502).json({
        success: false,
        error: userFriendlyMsg,
        message: userFriendlyMsg
      });
    }

    let cleanJson = rawJson;
    if (cleanJson.startsWith("```json")) {
      cleanJson = cleanJson.replace(/^```json\s*/i, "").replace(/\s*```$/, "");
    } else if (cleanJson.startsWith("```")) {
      cleanJson = cleanJson.replace(/^```\s*/, "").replace(/\s*```$/, "");
    }

    let parsedData: Record<string, any> = {};
    try {
      parsedData = JSON.parse(cleanJson);
    } catch {
      parsedData = {};
    }

    const elapsed = Date.now() - startTime;

    return res.status(200).json({
      success: true,
      status: "ok",
      engine: "ai_lite",
      engineName: `Gemini Flash 신분증 OCR (${modelUsed})`,
      data: parsedData,
      executionTimeMs: elapsed,
      modelUsed,
    });
  } catch (err: any) {
    console.error("[Card OCR Error]", err);
    return res.status(500).json({
      success: false,
      error: err?.message || "신분증 OCR 처리 중 서버 오류가 발생했습니다.",
      message: err?.message || "Gemini Flash OCR 실행 실패"
    });
  }
}
