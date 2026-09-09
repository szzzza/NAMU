import { GEMINI_OCR_MODEL } from "../../server/ocrConfig.ts";

// Top-level: Zero heavy imports to prevent any Vercel Serverless Function cold-start/init crash.
// All required dependencies (like @google/genai) are loaded dynamically inside the handler.

const CHECKLIST_PROMPT_KEYS = `{
  "fillDate": "작성일자 (예: 2026.08.12)",
  "bodyHeight": "신장/키 (예: 165 cm 또는 165)",
  "bodyWeight": "체중/몸무게 (예: 76 kg 또는 76)",
  "managementNo": "관리번호 (예: 260812-102)",
  "customerName": "성명 / 위임인 (예: SUNAR NISAN)",
  "registrationNumber": "외국인등록번호 / 나이 (예: 880701-5200047 (38세))",
  "nationality": "국적 (예: 네팔)",
  "customerGender": "성별 (남 또는 여)",
  "customerContact": "연락처 (예: 010-6499-7701)",
  "marriageStatus": "결혼여부 및 동반가족 (결혼, 미혼, 결혼 (배우자 1, 자녀 1) 등)",
  "currentVisa": "현재 체류자격 (예: E-9)",
  "targetVisa": "희망 체류자격 (예: E-7-4R)",
  "education": "최종학력 (고졸, 전문학사, 학사, 석사, 박사 등 체크되거나 기재된 학력 - 최종학력 라인의 앞쪽 칸)",
  "schoolName": "최종학교명 (최종학력 라인의 뒤쪽 칸에 기재된 출신 학교명)",
  "stayPeriod": "국내 체류기간 (예: 2022.08.25 ~ 2027.06.25)",
  "drivingLicense": "국내 운전면허 (유 또는 무)",
  "certificates": "자격증 명칭",
  "jobSeekingPeriod": "구직기간 만료일 (구직기간 칸에 기재된 만료일. 만약 'YYYY.MM.DD ~ YYYY.MM.DD' 표기시 물결표(~) 뒤의 만료일 날짜만 추출)",
  "koreanTopik": "TOPIK 등급 (예: 2급)",
  "koreanKiip": "사회통합프로그램 단계 (예: 3단계)",
  "koreanLevel": "한국어 구사수준 (상, 중, 하 중 체크된 것)",
  "customerAddress": "거주지 주소",
  "prevCompany1_name": "직전 근무처 - 업체명",
  "prevCompany1_ceo": "직전 근무처 - 대표자",
  "prevCompany1_job": "직전 근무처 - 직무",
  "prevCompany1_phone": "직전 근무처 - 연락처",
  "prevCompany1_period": "직전 근무처 - 재직기간",
  "prevCompany1_wage": "직전 근무처 - 급여",
  "prevCompany1_location": "직전 근무처 - 소재지",
  "prevCompany2_name": "이전 근무처 - 업체명",
  "prevCompany2_ceo": "이전 근무처 - 대표자",
  "prevCompany2_job": "이전 근무처 - 직무",
  "prevCompany2_phone": "이전 근무처 - 연락처",
  "prevCompany2_period": "이전 근무처 - 재직기간",
  "prevCompany2_wage": "이전 근무처 - 급여",
  "prevCompany2_location": "이전 근무처 - 소재지",
  "desiredJob": "희망조건 - 희망직종",
  "desiredLocation": "희망조건 - 근무지역",
  "desiredSalary": "희망조건 - 급여",
  "desiredBonus": "희망조건 - 상여금",
  "workDays": "희망조건 - 근무일수",
  "workShift": "희망조건 - 근무형태 (주, 야, 주/야 또는 주와 야 모두 표시/동그라미된 경우 반드시 '관계없음'으로 추출)",
  "shiftRotation": "희망조건 - 교대근무 (O 또는 X)",
  "mealsProvided": "희망조건 - 식사제공 (조식, 중식, 석식)",
  "dormitory": "희망조건 - 기숙사 (O, X, 관계없음)",
  "holidayPreference": "희망조건 - 휴일 (일요일, 공휴일, 매주 토요일 등)",
  "specialNotes": "특이사항 (비고)"
}`;

function normalizeWorkShift(data: Record<string, string>): Record<string, string> {
  if (!data || !data.workShift) return data;
  const val = data.workShift.trim();
  if (
    (val.includes("주") && val.includes("야")) ||
    val.includes("주/야") ||
    val.includes("주,야") ||
    val.includes("주 야") ||
    val.includes("주, 야") ||
    val.includes("주,야둘다") ||
    val.includes("주야")
  ) {
    return { ...data, workShift: "관계없음" };
  }
  return data;
}

export default async function handler(req: any, res: any) {
  const startTime = Date.now();

  // Always return application/json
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
    const { imageBase64, engineMode = "ai_lite" } = body;

    if (!imageBase64) {
      return res.status(400).json({
        success: false,
        error: "Missing imageBase64 parameter",
        message: "이미지 데이터(imageBase64)가 전송되지 않았습니다."
      });
    }

    const apiKey = process.env.GEMINI_API_KEY?.trim();

    // GEMINI_API_KEY 검증 - 없으면 절대 크래시 없이 JSON 응답 반환
    if (!apiKey) {
      return res.status(500).json({
        success: false,
        error: "GEMINI_API_KEY is not configured",
        message: "Vercel 환경변수에 GEMINI_API_KEY가 설정되어 있지 않습니다. Vercel Project Settings > Environment Variables에서 추가해 주세요."
      });
    }

    // Dynamic import to prevent top-level module evaluation crashes
    const { GoogleGenAI } = await import("@google/genai");
    const ai = new GoogleGenAI({ apiKey });

    const cleanBase64 = imageBase64.replace(/^data:image\/[a-zA-Z]+;base64,/, "");
    const prompt = `이 이미지는 한국 구직자 체크리스트 서식입니다. 46개 모든 항목을 정확하게 파싱하여 지정된 JSON 키로 반환하세요.\n[JSON 키]\n${CHECKLIST_PROMPT_KEYS}`;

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

    console.log(`[Checklist OCR] Processing with model: ${modelUsed}`);

    let attempt = 0;
    while (attempt <= MAX_ADDITIONAL_RETRIES) {
      attempt++;
      try {
        const response = await ai.models.generateContent({
          model: modelUsed,
          contents: [
            {
              role: "user",
              parts: [
                { inlineData: { mimeType: "image/jpeg", data: cleanBase64 } },
                { text: prompt },
              ],
            },
          ],
          config: {
            responseMimeType: "application/json",
          },
        });

        rawJson = (response.text || "").trim();
        if (rawJson) {
          callSucceeded = true;
          console.log(`[Checklist OCR] Success with model: ${modelUsed} (attempt ${attempt})`);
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
      const rawErrMsg = lastErr?.message || "초고속 AI OCR 실행 중 Gemini API 호출 실패";
      let userFriendlyMsg = rawErrMsg;
      try {
        if (rawErrMsg.includes("{") && rawErrMsg.includes("}")) {
          const parsed = JSON.parse(rawErrMsg);
          if (parsed?.error?.message) {
            userFriendlyMsg = parsed.error.message;
          }
        }
      } catch {
        // keep userFriendlyMsg as is
      }

      if (userFriendlyMsg.includes("503") || userFriendlyMsg.includes("UNAVAILABLE") || userFriendlyMsg.includes("high demand")) {
        userFriendlyMsg = "Google AI 서버에 일시적인 사용량 급증(503)이 발생했습니다. 잠시 후 [재인식]을 클릭해 주세요.";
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

    let parsedData: Record<string, string> = {};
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
      engineName: `초고속 AI OCR (${modelUsed})`,
      data: normalizeWorkShift(parsedData),
      executionTimeMs: elapsed,
      apiCalls: { vision: 0, gemini: 1, drive: 0 },
      modelUsed,
    });
  } catch (err: any) {
    console.error("[Vercel OCR Handler Error]", err);
    return res.status(500).json({
      success: false,
      error: err?.message || "OCR 처리 중 서버 오류가 발생했습니다.",
      message: err?.message || "초고속 AI OCR 실행 실패"
    });
  }
}
