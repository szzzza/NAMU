import axios from "axios";
import { GoogleGenAI } from "@google/genai";
import { GEMINI_OCR_MODEL } from "../../api/ocr/ocrConfig.ts";

export type OcrEngineMode =
  | "fast_vision"
  | "hybrid"
  | "ai_precise"
  | "ai_lite"
  | "google_drive";

export interface OcrEngineResult {
  status: "ok";
  engine: OcrEngineMode;
  engineName: string;
  data: Record<string, string>;
  executionTimeMs: number;
  apiCalls: {
    vision: number;
    gemini: number;
    drive: number;
  };
  modelUsed?: string;
}

/**
  46 Fields Checklist Schema Prompt
*/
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

/**
 * 1. Call Google Cloud Vision REST API
 */
export async function callGoogleCloudVisionOcr(
  imageBase64: string,
  getOAuth2Client?: () => any
): Promise<string> {
  const cleanBase64 = imageBase64.replace(/^data:image\/[a-zA-Z]+;base64,/, "");

  let oauthToken: string | null = null;
  if (getOAuth2Client) {
    try {
      const authClient = getOAuth2Client();
      if (authClient) {
        const tokenRes = await authClient.getAccessToken();
        if (tokenRes?.token) {
          oauthToken = tokenRes.token;
        }
      }
    } catch (e: any) {
      console.warn("[Cloud Vision] OAuth token lookup notice:", e?.message || e);
    }
  }

  const visionApiKey =
    process.env.GOOGLE_CLOUD_VISION_API_KEY ||
    process.env.GOOGLE_VISION_API_KEY;

  let url = "https://vision.googleapis.com/v1/images:annotate";
  let requestHeaders: Record<string, string> = {
    "Content-Type": "application/json",
  };

  if (oauthToken) {
    requestHeaders["Authorization"] = `Bearer ${oauthToken}`;
  } else if (visionApiKey) {
    url += `?key=${visionApiKey}`;
  } else {
    throw new Error(
      "Google Cloud Vision API 인증 키(GOOGLE_CLOUD_VISION_API_KEY) 또는 OAuth2 토큰이 설정되지 않았습니다."
    );
  }

  try {
    const response = await axios.post(
      url,
      {
        requests: [
          {
            image: { content: cleanBase64 },
            features: [{ type: "DOCUMENT_TEXT_DETECTION" }],
          },
        ],
      },
      { headers: requestHeaders, timeout: 25000 }
    );

    const fullText =
      response.data?.responses?.[0]?.fullTextAnnotation?.text ||
      response.data?.responses?.[0]?.textAnnotations?.[0]?.description ||
      "";

    if (!fullText) {
      throw new Error("Google Cloud Vision API에서 텍스트를 추출하지 못했습니다.");
    }

    return fullText;
  } catch (err: any) {
    const errorMsg =
      err?.response?.data?.error?.message ||
      err?.message ||
      "Google Cloud Vision API 요청 실패";
    throw new Error(`Google Cloud Vision OCR 오류: ${errorMsg}`);
  }
}

/**
 * Code-based Rule Matcher for quick field extraction
 */
export function mapChecklistRules(rawText: string): Record<string, string> {
  const result: Record<string, string> = {};

  const dateMatch = rawText.match(/(?:작성일자|작성일|날짜)[:\s]*([0-9]{4}[.\-/][0-9]{1,2}[.\-/][0-9]{1,2})/);
  if (dateMatch) result.fillDate = dateMatch[1];

  const heightMatch = rawText.match(/(?:신장|키)[:\s]*([0-9]{2,3})\s*(?:cm)?/i);
  if (heightMatch) result.bodyHeight = `${heightMatch[1]} cm`;

  const weightMatch = rawText.match(/(?:체중|몸무게)[:\s]*([0-9]{2,3})\s*(?:kg)?/i);
  if (weightMatch) result.bodyWeight = `${weightMatch[1]} kg`;

  const mgmtMatch = rawText.match(/(?:관리번호)[:\s]*([0-9A-Za-z\-]+)/);
  if (mgmtMatch) result.managementNo = mgmtMatch[1];

  const nameMatch = rawText.match(/(?:성명|성 명|위임인)[:\s]*([가-힣A-Za-z\s]{2,30})/);
  if (nameMatch) result.customerName = nameMatch[1].trim();

  const regMatch = rawText.match(/([0-9]{6}-[0-9]{7})/);
  if (regMatch) result.registrationNumber = regMatch[1];

  const natMatch = rawText.match(/(?:국적)[:\s]*([가-힣A-Za-z]+)/);
  if (natMatch) result.nationality = natMatch[1].trim();

  const phoneMatch = rawText.match(/(01[016789]-?[0-9]{3,4}-?[0-9]{4})/);
  if (phoneMatch) result.customerContact = phoneMatch[1];

  const visaMatch = rawText.match(/(?:현재\s*체류자격|체류자격)[:\s]*([A-Z0-9\-]+)/i);
  if (visaMatch) result.currentVisa = visaMatch[1].toUpperCase();

  const targetVisaMatch = rawText.match(/(?:희망\s*체류자격)[:\s]*([A-Z0-9\-]+)/i);
  if (targetVisaMatch) result.targetVisa = targetVisaMatch[1].toUpperCase();

  const addrMatch = rawText.match(/(?:주소|거주지)[:\s]*([가-힣0-9a-zA-Z\s\-(),.]+)/);
  if (addrMatch) result.customerAddress = addrMatch[1].trim();

  // 근무형태 규칙: 주/야 둘 다 포함 또는 주/야 선택 시 '관계없음'으로 변환
  const shiftMatch = rawText.match(/(?:근무형태|근무\s*형태)[:\s]*([가-힣/,\s]+)/);
  if (shiftMatch) {
    const shiftVal = shiftMatch[1].trim();
    if ((shiftVal.includes("주") && shiftVal.includes("야")) || shiftVal.includes("주/야") || shiftVal.includes("주,야") || shiftVal.includes("관계없음")) {
      result.workShift = "관계없음";
    } else if (shiftVal.includes("주")) {
      result.workShift = "주간";
    } else if (shiftVal.includes("야")) {
      result.workShift = "야간";
    }
  }

  return result;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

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

async function executeGeminiWithFallback(
  ai: GoogleGenAI,
  parts: any[],
  responseMimeType?: string
): Promise<{ text: string; modelUsed: string }> {
  let lastErr: any = null;
  const modelName = GEMINI_OCR_MODEL;
  const RETRY_DELAYS = [2000, 5000, 10000]; // 1차 실패 -> 2초, 2차 실패 -> 5초, 3차 실패 -> 10초
  const MAX_ADDITIONAL_RETRIES = 3;

  let attempt = 0;
  while (attempt <= MAX_ADDITIONAL_RETRIES) {
    attempt++;
    try {
      const res = await ai.models.generateContent({
        model: modelName,
        contents: [{ role: "user", parts }],
        config: responseMimeType ? { responseMimeType } : { responseMimeType: "application/json" },
      });
      const text = (res.text || "").trim();
      if (text) {
        return { text, modelUsed: modelName };
      }
    } catch (err: any) {
      lastErr = err;
      const status = extractHttpStatus(err);
      console.warn(`attempt: ${attempt}, status: ${status}, model: ${modelName}`);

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
        await sleep(waitMs);
        continue;
      }
      break;
    }
  }

  throw lastErr || new Error(`Gemini OCR 처리 실패 (${modelName})`);
}

/**
 * Text-only Gemini Structuring (super fast, ~0.8s)
 */
export async function structureOcrTextWithGemini(
  rawText: string,
  ai: GoogleGenAI,
  targetKeys?: string[]
): Promise<Record<string, string>> {
  const prompt = `다음은 한국 구직자 체크리스트 서식에서 추출된 텍스트 원문입니다:

${rawText}

위 원문에서 아래 JSON 항목들을 파싱하여 순수 JSON 객체 하나로 응답하세요.
내용이 없거나 공란인 항목은 빈 문자열 ""로 설정하세요.
설명이나 마크다운 없이 오직 JSON만 출력하세요.

[JSON 키 목록]
${CHECKLIST_PROMPT_KEYS}`;

  try {
    const { text } = await executeGeminiWithFallback(ai, [{ text: prompt }], "application/json");
    let cleanJson = text;
    if (cleanJson.startsWith("```json")) {
      cleanJson = cleanJson.replace(/^```json\s*/i, "").replace(/\s*```$/, "");
    } else if (cleanJson.startsWith("```")) {
      cleanJson = cleanJson.replace(/^```\s*/, "").replace(/\s*```$/, "");
    }
    return JSON.parse(cleanJson);
  } catch (e) {
    console.warn("[Structure OCR Text] JSON parse warning:", e);
    return {};
  }
}

/**
 * Hybrid Gemini Selective Analysis for missing/ambiguous/checkbox fields
 */
export async function analyzeMissingFieldsWithGemini(
  imageBase64: string,
  missingKeys: string[],
  ai: GoogleGenAI
): Promise<Record<string, string>> {
  if (missingKeys.length === 0) return {};

  const cleanBase64 = imageBase64.replace(/^data:image\/[a-zA-Z]+;base64,/, "");

  const prompt = `이 이미지는 한국 구직자 체크리스트 서식 스캔본입니다.
다음 ${missingKeys.length}개 지정된 필드만 이미지에서 정밀 판독하여 JSON 객체로 반환하세요.
(체크박스, 동그라미(O), 손글씨, 선택 항목 등)

[요청 필드 키 목록]
${JSON.stringify(missingKeys, null, 2)}

[JSON 키 명세 참고]
${CHECKLIST_PROMPT_KEYS}

설명 없이 오직 순수 JSON 객체만 반환하세요.`;

  try {
    const { text } = await executeGeminiWithFallback(
      ai,
      [
        { inlineData: { mimeType: "image/jpeg", data: cleanBase64 } },
        { text: prompt },
      ],
      "application/json"
    );

    let cleanJson = text;
    if (cleanJson.startsWith("```json")) {
      cleanJson = cleanJson.replace(/^```json\s*/i, "").replace(/\s*```$/, "");
    } else if (cleanJson.startsWith("```")) {
      cleanJson = cleanJson.replace(/^```\s*/, "").replace(/\s*```$/, "");
    }
    return JSON.parse(cleanJson);
  } catch (e) {
    console.warn("[Hybrid Selective OCR] JSON parse warning:", e);
    return {};
  }
}

/**
 * Normalize workShift value: If it contains both 주 and 야, or 주/야, 주,야, convert to '관계없음'
 */
function normalizeWorkShiftValue(data: Record<string, string>): Record<string, string> {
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

/**
 * Master OCR Executor for all 5 Engine Modes
 */
export async function processMultiEngineOcr(
  engineMode: OcrEngineMode,
  imageBase64: string,
  ai: GoogleGenAI | null,
  getOAuth2Client?: () => any,
  getDriveClient?: () => any
): Promise<OcrEngineResult> {
  const startTime = performance.now();

  if (engineMode === "fast_vision") {
    // 1. 빠른 OCR (Google Cloud Vision DOCUMENT_TEXT_DETECTION with Gemini fallback)
    let rawText = "";
    let usedVisionApi = 0;
    try {
      rawText = await callGoogleCloudVisionOcr(imageBase64, getOAuth2Client);
      usedVisionApi = 1;
    } catch (visionErr: any) {
      console.warn("[Fast Vision Fallback Notice]", visionErr?.message || visionErr);
      if (!ai) {
        throw visionErr;
      }
      // Fallback: Use Gemini with resilient multi-model fallback to extract visible text directly from image
      const cleanBase64 = imageBase64.replace(/^data:image\/[a-zA-Z]+;base64,/, "");
      const prompt = `이 구직자 체크리스트 서식 이미지에서 보이는 모든 텍스트를 있는 그대로 줄바꿈하여 출력하세요.`;
      const { text } = await executeGeminiWithFallback(
        ai,
        [
          { inlineData: { mimeType: "image/jpeg", data: cleanBase64 } },
          { text: prompt },
        ]
      );
      rawText = text || "";
    }

    let parsedData: Record<string, string> = mapChecklistRules(rawText);
    let geminiCalls = usedVisionApi === 0 ? 1 : 0;

    // Use Gemini text structuring for full 46 fields if AI is available
    if (ai) {
      const structured = await structureOcrTextWithGemini(rawText, ai);
      geminiCalls += 1;
      parsedData = { ...structured, ...parsedData };
    }

    const elapsed = Math.round(performance.now() - startTime);

    return {
      status: "ok",
      engine: "fast_vision",
      engineName: usedVisionApi ? "빠른 OCR (Google Cloud Vision)" : "빠른 OCR (Gemini Vision 대체)",
      data: normalizeWorkShiftValue(parsedData),
      executionTimeMs: elapsed,
      apiCalls: { vision: usedVisionApi, gemini: geminiCalls, drive: 0 },
    };
  }

  if (engineMode === "hybrid") {
    // 2. 하이브리드 OCR (Vision text + Rule mapping + Selective Gemini for ambiguous/checkbox)
    let rawText = "";
    let usedVisionApi = 0;
    try {
      rawText = await callGoogleCloudVisionOcr(imageBase64, getOAuth2Client);
      usedVisionApi = 1;
    } catch (visionErr: any) {
      console.warn("[Hybrid Vision Fallback Notice]", visionErr?.message || visionErr);
      if (!ai) {
        throw visionErr;
      }
      const cleanBase64 = imageBase64.replace(/^data:image\/[a-zA-Z]+;base64,/, "");
      const prompt = `이 구직자 체크리스트 서식 이미지에서 보이는 모든 텍스트를 있는 그대로 줄바꿈하여 출력하세요.`;
      const { text } = await executeGeminiWithFallback(
        ai,
        [
          { inlineData: { mimeType: "image/jpeg", data: cleanBase64 } },
          { text: prompt },
        ]
      );
      rawText = text || "";
    }

    const ruleData = mapChecklistRules(rawText);
    let geminiCalls = usedVisionApi === 0 ? 1 : 0;
    let mergedData = { ...ruleData };

    if (ai) {
      // Structure full text first
      const textStructured = await structureOcrTextWithGemini(rawText, ai);
      geminiCalls++;
      mergedData = { ...textStructured, ...ruleData };

      // Find missing or ambiguous checkbox fields
      const allKeys = Object.keys(JSON.parse(CHECKLIST_PROMPT_KEYS));
      const missingOrCheckboxKeys = allKeys.filter((k) => {
        const val = mergedData[k];
        const isCheckboxOrChoice =
          k.includes("Gender") ||
          k.includes("marriage") ||
          k.includes("education") ||
          k.includes("driving") ||
          k.includes("korean") ||
          k.includes("shift") ||
          k.includes("Rotation") ||
          k.includes("dormitory") ||
          k.includes("meals");
        return !val || val.trim() === "" || isCheckboxOrChoice;
      });

      if (missingOrCheckboxKeys.length > 0) {
        const selectiveData = await analyzeMissingFieldsWithGemini(
          imageBase64,
          missingOrCheckboxKeys,
          ai
        );
        geminiCalls++;
        mergedData = { ...mergedData, ...selectiveData };
      }
    }

    const elapsed = Math.round(performance.now() - startTime);

    return {
      status: "ok",
      engine: "hybrid",
      engineName: usedVisionApi ? "하이브리드 OCR (Vision + Gemini 보조분석)" : "하이브리드 OCR (Gemini Vision + 정밀보조)",
      data: normalizeWorkShiftValue(mergedData),
      executionTimeMs: elapsed,
      apiCalls: { vision: usedVisionApi, gemini: geminiCalls, drive: 0 },
    };
  }

  if (engineMode === "google_drive") {
    // 3. Google Drive OCR (Convert image/PDF to Google Doc -> text/plain -> auto-delete temp Doc)
    if (!getDriveClient) {
      throw new Error("Google Drive OAuth 연동이 설정되지 않았습니다.");
    }
    const driveClient = getDriveClient();
    if (!driveClient) {
      throw new Error("Google Drive 클라이언트를 초기화할 수 없습니다.");
    }

    const cleanBase64 = imageBase64.replace(/^data:image\/[a-zA-Z]+;base64,/, "");
    const imgBuffer = Buffer.from(cleanBase64, "base64");

    const { executeGoogleDriveOcr } = await import("./documentOcrService.ts");
    const extractedText = await executeGoogleDriveOcr(
      driveClient,
      imgBuffer,
      "image/jpeg"
    );

    let parsedData: Record<string, string> = mapChecklistRules(extractedText);
    let geminiCalls = 0;

    if (ai) {
      const structured = await structureOcrTextWithGemini(extractedText, ai);
      geminiCalls = 1;
      parsedData = { ...structured, ...parsedData };
    }

    const elapsed = Math.round(performance.now() - startTime);

    return {
      status: "ok",
      engine: "google_drive",
      engineName: "Google Drive OCR (Docs 변환 & 자동 삭제)",
      data: normalizeWorkShiftValue(parsedData),
      executionTimeMs: elapsed,
      apiCalls: { vision: 0, gemini: geminiCalls, drive: 3 }, // Create, Export, Delete = 3 Drive API calls
    };
  }

  if (engineMode === "ai_lite") {
    // 4. 초고속 AI OCR (Gemini Flash-Lite)
    if (!ai) {
      throw new Error("GEMINI_API_KEY is not configured");
    }

    const cleanBase64 = imageBase64.replace(/^data:image\/[a-zA-Z]+;base64,/, "");
    const prompt = `이 이미지는 한국 구직자 체크리스트 서식입니다. 46개 모든 항목을 정확하게 파싱하여 지정된 JSON 키로 반환하세요.\n[JSON 키]\n${CHECKLIST_PROMPT_KEYS}`;

    const { text: rawJson, modelUsed } = await executeGeminiWithFallback(
      ai,
      [
        { inlineData: { mimeType: "image/jpeg", data: cleanBase64 } },
        { text: prompt },
      ],
      "application/json"
    );

    let cleanJson = rawJson;
    if (cleanJson.startsWith("```json")) {
      cleanJson = cleanJson.replace(/^```json\s*/i, "").replace(/\s*```$/, "");
    } else if (cleanJson.startsWith("```")) {
      cleanJson = cleanJson.replace(/^```\s*/, "").replace(/\s*```$/, "");
    }

    let parsedData: Record<string, string> = {};
    try {
      parsedData = JSON.parse(cleanJson);
    } catch (e) {
      parsedData = {};
    }

    const elapsed = Math.round(performance.now() - startTime);

    return {
      status: "ok",
      engine: "ai_lite",
      engineName: `초고속 AI OCR (${modelUsed})`,
      data: normalizeWorkShiftValue(parsedData),
      executionTimeMs: elapsed,
      apiCalls: { vision: 0, gemini: 1, drive: 0 },
      modelUsed,
    };
  }

  // 5. AI 정밀 OCR (Gemini 3.7 Flash)
  if (!ai) {
    throw new Error("GEMINI_API_KEY 설정이 되어있지 않습니다.");
  }

  const cleanBase64 = imageBase64.replace(/^data:image\/[a-zA-Z]+;base64,/, "");
  const prompt = `이 이미지는 한국 구직자 체크리스트 서식입니다. 46개 모든 항목을 정밀 판독하여 지정된 JSON 키로 반환하세요.\n[JSON 키]\n${CHECKLIST_PROMPT_KEYS}`;

  const { text: rawJson, modelUsed } = await executeGeminiWithFallback(
    ai,
    [
      { inlineData: { mimeType: "image/jpeg", data: cleanBase64 } },
      { text: prompt },
    ],
    "application/json"
  );

  let cleanJson = rawJson;
  if (cleanJson.startsWith("```json")) {
    cleanJson = cleanJson.replace(/^```json\s*/i, "").replace(/\s*```$/, "");
  } else if (cleanJson.startsWith("```")) {
    cleanJson = cleanJson.replace(/^```\s*/, "").replace(/\s*```$/, "");
  }

  let parsedData: Record<string, string> = {};
  try {
    parsedData = JSON.parse(cleanJson);
  } catch (e) {
    parsedData = {};
  }

  const elapsed = Math.round(performance.now() - startTime);

  return {
    status: "ok",
    engine: "ai_precise",
    engineName: `AI 정밀 OCR (${modelUsed})`,
    data: normalizeWorkShiftValue(parsedData),
    executionTimeMs: elapsed,
    apiCalls: { vision: 0, gemini: 1, drive: 0 },
    modelUsed,
  };
}
