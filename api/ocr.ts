import { GEMINI_OCR_MODEL } from "../server/ocrConfig.ts";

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

function normalizeWorkShift(data: Record<string, any>): Record<string, any> {
  if (!data || !data.workShift) return data;
  const val = String(data.workShift).trim();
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

const CARD_PROMPT = `이 이미지는 대한민국 외국인등록증(Alien Registration Card) 또는 여권 이미지입니다.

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

  if (
    msg.includes("503") ||
    msg.includes("UNAVAILABLE") ||
    msg.includes("high demand") ||
    msg.includes("overloaded")
  ) {
    return 503;
  }
  if (
    msg.includes("429") ||
    msg.includes("RESOURCE_EXHAUSTED") ||
    msg.includes("quota") ||
    msg.includes("rate limit") ||
    msg.includes("Too Many Requests")
  ) {
    return 429;
  }
  const match = msg.match(/\b([45]\d{2})\b/);
  if (match) {
    return parseInt(match[1], 10);
  }
  return 500;
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const RETRY_DELAYS = [2000, 5000, 10000];
const MAX_ADDITIONAL_RETRIES = 3;

async function parseJsonBody(req: any): Promise<any> {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string" && req.body.trim()) {
    try {
      return JSON.parse(req.body);
    } catch {
      return {};
    }
  }
  return new Promise((resolve) => {
    let raw = "";
    req.on("data", (chunk: any) => {
      raw += chunk;
    });
    req.on("end", () => {
      try {
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve({});
      }
    });
    req.on("error", () => resolve({}));
  });
}

export default async function handler(req: any, res: any) {
  const startTime = Date.now();

  if (res && typeof res.setHeader === "function") {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
  }

  if (req.method === "OPTIONS") {
    if (typeof res.status === "function") {
      return res.status(200).json({ success: true });
    }
    res.statusCode = 200;
    res.end(JSON.stringify({ success: true }));
    return;
  }

  if (req.method !== "POST") {
    const errorPayload = {
      success: false,
      error: "Method Not Allowed",
      message: "POST 요청만 허용됩니다.",
    };
    if (typeof res.status === "function") {
      return res.status(405).json(errorPayload);
    }
    res.statusCode = 405;
    res.end(JSON.stringify(errorPayload));
    return;
  }

  try {
    const body = await parseJsonBody(req);
    const action = (
      body.action ||
      (req.url?.includes("card") ? "CARD" : req.url?.includes("checklist") ? "CHECKLIST" : "") ||
      (body.cardType || body.frontDataUrl || body.backDataUrl ? "CARD" : "CHECKLIST")
    ).toUpperCase();

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      const errorPayload = {
        success: false,
        error: "GEMINI_API_KEY is not configured",
        message:
          "Vercel 환경변수에 GEMINI_API_KEY가 설정되어 있지 않습니다. Vercel Project Settings > Environment Variables에서 추가해 주세요.",
      };
      if (typeof res.status === "function") {
        return res.status(500).json(errorPayload);
      }
      res.statusCode = 500;
      res.end(JSON.stringify(errorPayload));
      return;
    }

    const { GoogleGenAI } = await import("@google/genai");
    const ai = new GoogleGenAI({ apiKey });
    const modelUsed = GEMINI_OCR_MODEL;

    // --- Action: CARD ---
    if (action === "CARD") {
      const {
        imageBase64,
        frontDataUrl,
        frontDataUrlRotated,
        backDataUrl,
        backDataUrlRotated,
      } = body;

      const imagesToProcess: string[] = [];
      if (frontDataUrl) imagesToProcess.push(frontDataUrl);
      if (frontDataUrlRotated) imagesToProcess.push(frontDataUrlRotated);
      if (backDataUrl) imagesToProcess.push(backDataUrl);
      if (backDataUrlRotated) imagesToProcess.push(backDataUrlRotated);
      if (imagesToProcess.length === 0 && imageBase64) imagesToProcess.push(imageBase64);

      if (imagesToProcess.length === 0) {
        const errorPayload = {
          success: false,
          error: "Missing image parameters",
          message: "이미지 데이터가 전송되지 않았습니다.",
        };
        if (typeof res.status === "function") {
          return res.status(400).json(errorPayload);
        }
        res.statusCode = 400;
        res.end(JSON.stringify(errorPayload));
        return;
      }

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
      parts.push({ text: CARD_PROMPT });

      console.log(`[Unified OCR: CARD] Processing with model: ${modelUsed}`);

      let rawJson = "";
      let callSucceeded = false;
      let lastErr: any = null;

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
            console.log(`[Unified OCR: CARD] Success with model: ${modelUsed} (attempt ${attempt})`);
            break;
          }
        } catch (err: any) {
          lastErr = err;
          const status = extractHttpStatus(err);
          console.warn(`attempt: ${attempt}, status: ${status}, model: ${modelUsed}`);

          if (status >= 400 && status < 500 && status !== 429) {
            break;
          }
          const isRetryable = status === 503 || status === 429;
          if (!isRetryable) {
            break;
          }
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
        } catch {}

        if (
          userFriendlyMsg.includes("503") ||
          userFriendlyMsg.includes("UNAVAILABLE") ||
          userFriendlyMsg.includes("high demand")
        ) {
          userFriendlyMsg =
            "Google AI 서버에 일시적인 사용량 급증(503)이 발생했습니다. 잠시 후 다시 시도해 주세요.";
        }

        const failPayload = {
          success: false,
          error: userFriendlyMsg,
          message: userFriendlyMsg,
        };
        if (typeof res.status === "function") {
          return res.status(502).json(failPayload);
        }
        res.statusCode = 502;
        res.end(JSON.stringify(failPayload));
        return;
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
      const successPayload = {
        success: true,
        status: "ok",
        engine: "ai_lite",
        engineName: `Gemini Flash 신분증 OCR (${modelUsed})`,
        data: parsedData,
        executionTimeMs: elapsed,
        modelUsed,
      };

      if (typeof res.status === "function") {
        return res.status(200).json(successPayload);
      }
      res.statusCode = 200;
      res.end(JSON.stringify(successPayload));
      return;
    }

    // --- Action: CHECKLIST ---
    const { imageBase64 } = body;
    if (!imageBase64) {
      const errorPayload = {
        success: false,
        error: "Missing imageBase64 parameter",
        message: "이미지 데이터(imageBase64)가 전송되지 않았습니다.",
      };
      if (typeof res.status === "function") {
        return res.status(400).json(errorPayload);
      }
      res.statusCode = 400;
      res.end(JSON.stringify(errorPayload));
      return;
    }

    const cleanBase64 = imageBase64.replace(/^data:image\/[a-zA-Z]+;base64,/, "");
    const prompt = `이 이미지는 한국 구직자 체크리스트 서식입니다. 46개 모든 항목을 정확하게 파싱하여 지정된 JSON 키로 반환하세요.\n[JSON 키]\n${CHECKLIST_PROMPT_KEYS}`;

    console.log(`[Unified OCR: CHECKLIST] Processing with model: ${modelUsed}`);

    let rawJson = "";
    let callSucceeded = false;
    let lastErr: any = null;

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
          console.log(
            `[Unified OCR: CHECKLIST] Success with model: ${modelUsed} (attempt ${attempt})`
          );
          break;
        }
      } catch (err: any) {
        lastErr = err;
        const status = extractHttpStatus(err);
        console.warn(`attempt: ${attempt}, status: ${status}, model: ${modelUsed}`);

        if (status >= 400 && status < 500 && status !== 429) {
          break;
        }
        const isRetryable = status === 503 || status === 429;
        if (!isRetryable) {
          break;
        }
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
      } catch {}

      if (
        userFriendlyMsg.includes("503") ||
        userFriendlyMsg.includes("UNAVAILABLE") ||
        userFriendlyMsg.includes("high demand")
      ) {
        userFriendlyMsg =
          "Google AI 서버에 일시적인 사용량 급증(503)이 발생했습니다. 잠시 후 [재인식]을 클릭해 주세요.";
      }

      const failPayload = {
        success: false,
        error: userFriendlyMsg,
        message: userFriendlyMsg,
      };
      if (typeof res.status === "function") {
        return res.status(502).json(failPayload);
      }
      res.statusCode = 502;
      res.end(JSON.stringify(failPayload));
      return;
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
    const successPayload = {
      success: true,
      status: "ok",
      engine: "ai_lite",
      engineName: `초고속 AI OCR (${modelUsed})`,
      data: normalizeWorkShift(parsedData),
      executionTimeMs: elapsed,
      apiCalls: { vision: 0, gemini: 1, drive: 0 },
      modelUsed,
    };

    if (typeof res.status === "function") {
      return res.status(200).json(successPayload);
    }
    res.statusCode = 200;
    res.end(JSON.stringify(successPayload));
    return;
  } catch (err: any) {
    console.error("[Unified OCR Handler Error]", err);
    const errPayload = {
      success: false,
      error: err?.message || "OCR 처리 중 서버 오류가 발생했습니다.",
      message: err?.message || "초고속 AI OCR 실행 실패",
    };
    if (typeof res.status === "function") {
      return res.status(500).json(errPayload);
    }
    res.statusCode = 500;
    res.end(JSON.stringify(errPayload));
  }
}
