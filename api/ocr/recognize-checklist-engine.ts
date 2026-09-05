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
  "education": "최종학력 (고졸, 전문학사, 학사, 석사, 박사 중 체크된 것)",
  "schoolName": "최종학교명",
  "stayPeriod": "국내 체류기간 (예: 2022.08.25 ~ 2027.06.25)",
  "drivingLicense": "국내 운전면허 (유 또는 무)",
  "certificates": "자격증 명칭",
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
      return res.status(200).json({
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

    const candidateModels = [
      "gemini-2.5-flash",
      "gemini-flash-latest",
      "gemini-2.5-flash-lite",
      "gemini-3.1-flash-lite",
      "gemini-3.8-flash",
    ];

    let rawJson = "";
    let modelUsed = candidateModels[0];
    let callSucceeded = false;
    let lastErr: any = null;

    const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

    for (const modelName of candidateModels) {
      // Try up to 2 attempts per candidate model with short backoff on transient errors (503/429/etc.)
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          if (attempt > 0) {
            await delay(400 + Math.random() * 300);
          }

          // First try with thinkingBudget: 0 for ultra-low latency response
          try {
            const response = await ai.models.generateContent({
              model: modelName,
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
                thinkingConfig: { thinkingBudget: 0 },
              } as any,
            });

            rawJson = (response.text || "").trim();
            if (rawJson) {
              modelUsed = modelName;
              callSucceeded = true;
              break;
            }
          } catch (firstErr: any) {
            const errMsg = String(firstErr?.message || firstErr);
            const is503OrRateLimit =
              errMsg.includes("503") ||
              errMsg.includes("UNAVAILABLE") ||
              errMsg.includes("high demand") ||
              errMsg.includes("429") ||
              errMsg.includes("RESOURCE_EXHAUSTED");

            if (is503OrRateLimit && attempt === 0) {
              // Retry with delay on next attempt
              continue;
            }

            // Fallback without thinkingConfig if unsupported or errored
            const response = await ai.models.generateContent({
              model: modelName,
              contents: [
                {
                  role: "user",
                  parts: [
                    { inlineData: { mimeType: "image/jpeg", data: cleanBase64 } },
                    { text: prompt },
                  ],
                },
              ],
              config: { responseMimeType: "application/json" },
            });

            rawJson = (response.text || "").trim();
            if (rawJson) {
              modelUsed = modelName;
              callSucceeded = true;
              break;
            }
          }
        } catch (err: any) {
          lastErr = err;
          const errMsg = String(err?.message || err);
          console.warn(`[ai_lite OCR] Model ${modelName} (attempt ${attempt + 1}) failed:`, errMsg);
          const is503OrRateLimit =
            errMsg.includes("503") ||
            errMsg.includes("UNAVAILABLE") ||
            errMsg.includes("high demand") ||
            errMsg.includes("429") ||
            errMsg.includes("RESOURCE_EXHAUSTED");

          if (is503OrRateLimit && attempt === 0) {
            await delay(500);
            continue;
          }
          // Move on to next candidate model
          break;
        }
      }

      if (callSucceeded) break;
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
        userFriendlyMsg = "Google AI 서버에 일시적인 사용량 급증(503)이 발생했습니다. 잠시 후 [재인식]을 클릭하시거나 [빠른 OCR] 또는 [하이브리드] 엔진을 선택해 주세요.";
      }

      return res.status(200).json({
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
    return res.status(200).json({
      success: false,
      error: err?.message || "OCR 처리 중 서버 오류가 발생했습니다.",
      message: err?.message || "초고속 AI OCR 실행 실패"
    });
  }
}
