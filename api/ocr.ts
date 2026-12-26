import { verifyStaffRequest, sendStaffAuthError } from "../server/auth/verifyStaffRequest.js";
import { loadServerPermissionContext, requireAnyPermission } from "../server/auth/permissionEvaluator.js";

const GEMINI_OCR_MODEL = "gemini-3.5-flash-lite";
const GEMINI_HIGHER_FLASH_MODEL = "gemini-3.5-flash-lite";

type DetectedCardType = "외국인등록증" | "국내거소신고증" | "영주증" | "알 수 없음";
type DetectedCardSide = "앞면" | "뒷면" | "앞뒤 모두";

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

const CARD_BATCH_PROMPT = `당신은 대한민국 출입국 신분증(외국인등록증, 국내거소신고증, 영주증) 정밀 OCR 전문가입니다.
첨부된 각 이미지/페이지(순서대로 id가 부여됨)를 하나씩 빠짐없이 분석하세요.

[최우선 지침]
1. 이미지가 90도/180도/270도 회전되어 있거나, A4 스캔본의 일부분에 카드가 배치되어 있거나, 한 페이지에 앞면과 뒷면이 함께 있어도 정확하게 판독하세요.
2. 각 이미지/페이지마다 반드시 신분증 종류(cardType)와 면 구분(side)을 판정하세요:
   - cardType (정확히 아래 4개 중 하나):
     * "외국인등록증" (외국인등록증 / RESIDENCE CARD / ALIEN REGISTRATION CARD)
     * "국내거소신고증" (국내거소신고증 / OVERSEAS KOREAN RESIDENT CARD / F-4 거소신고증)
     * "영주증" (영주증 / PERMANENT RESIDENT CARD / F-5 영주자격)
     * "알 수 없음" (신분증 종류가 명확하지 않거나 뒷면만 있어서 종류 표기가 없는 경우 등 — 뒷면에 국내거소신고증/영주증/외국인등록증 문구가 보이면 해당 종류로 판정)
   - side (정확히 아래 3개 중 하나):
     * "앞면": 증명사진, 성명, 등록번호/거소신고번호, 국적, 체류자격, 발급일자 등 앞면 정보만 있음
     * "뒷면": 체류기간 표, 체류지/거소지 변경 표, 확인 도장 등 뒷면 정보만 있음
     * "앞뒤 모두": 한 이미지 안에 앞면과 뒷면이 모두 보임
3. 각 이미지에서 실제로 보이는 정보만 추출하세요. 해당 이미지에 없는 면의 항목은 반드시 빈 문자열 "" 또는 빈 배열 [] 로 두세요. 절대로 없는 값을 추측해서 채우지 마세요.
4. 항목별 형식 규칙:
   - fullName: 영문 대문자 성명 (예: "THAPA GOKUL"). 한글명과 함께 있으면 영문만 fullName에, 한글만 fullNameKor에 분리하세요.
   - fullNameKor: 한글 성명이 표기된 경우만 기재, 없으면 "".
   - registrationNumber: 13자리 숫자 하이픈 형식 (예: "950917-5220032").
   - birthDate: YYYY.MM.DD 형식 (예: "1995.09.17").
   - nationality: 카드에 기재된 국적/지역 (예: "NEPAL", "VIETNAM", "CHINA", "중국").
   - gender: "남성" 또는 "여성" (모르면 "").
   - visaType: 체류자격 코드 (예: "E-9", "E-7-4", "F-4", "F-5", "H-2", "D-2").
   - issueDate: 앞면 발급일자 YYYY.MM.DD.
   - stayStartDate: 뒷면 체류기간 표의 가장 최근 허가/시작일 YYYY.MM.DD (없으면 "").
   - stayExpiryDate: 뒷면 체류기간 표의 가장 최근 만료일 YYYY.MM.DD (영주증 등 만료일 없는 경우 "").
   - customerAddress: 뒷면 체류지/거소지 표의 가장 최근(마지막) 주소 1개 (날짜/(신고) 제외 순수 주소, 없으면 "").
   - stayPeriodTable: 뒷면 체류기간 표의 각 행 문자열 배열 (예: ["2023.07.14 ~ 2026.06.15 (확인)"]).
   - addressHistoryTable: 뒷면 체류지/거소지 표의 각 행 문자열 배열 (예: ["2023.07.14 경기도 화성시 ... (신고)"]).
5. 위치 좌표(fieldLocations):
   - 각 항목 값을 실제로 읽은 정확한 영역의 box_2d를 [ymin, xmin, ymax, xmax] (0~1000 정수, 해당 이미지 기준) 형식으로 함께 반환하세요.
   - 빈 값이거나 위치를 확실히 알 수 없는 항목은 fieldLocations에서 생략하세요. 절대로 추측해서 좌표를 넣지 마세요.

[반환 JSON 형식 (마크다운 없이 순수 JSON 객체만)]
{
  "pages": [
    {
      "id": "입력된 항목 id 그대로",
      "cardType": "외국인등록증",
      "side": "앞면",
      "fullName": "",
      "fullNameKor": "",
      "registrationNumber": "",
      "birthDate": "",
      "nationality": "",
      "gender": "",
      "visaType": "",
      "issueDate": "",
      "stayStartDate": "",
      "stayExpiryDate": "",
      "customerAddress": "",
      "stayPeriodTable": [],
      "addressHistoryTable": [],
      "fieldLocations": {
        "fullName": [0, 0, 0, 0]
      }
    }
  ]
}`;

const PASSPORT_PROMPT = `당신은 국제표준(ICAO 9303 TD3) 여권 스캔본/사진 판독 전문가입니다.
첨부된 이미지(들) 전체를 샅샅이 살펴 여권 인적사항 페이지를 찾으세요.
이미지가 A4 전체 스캔본이거나, 여권이 페이지의 어느 위치(상단/중앙/하단)에 있거나, 90도/180도/270도 회전·뒤집혀·기울어져 있더라도 정확히 판독하세요.

[지침]
1. 여권 하단 2줄 MRZ(각 44자, 대문자 A-Z, 숫자 0-9, '<' 기호로만 구성)를 한 글자도 틀리지 않게 정밀하게 읽으세요.
   - mrzLine1은 반드시 'P'로 시작하는 44자
   - mrzLine2는 여권번호, 체크숫자, 국적, 생년월일, 체크숫자, 성별, 만료일, 체크숫자, 개인번호, 체크숫자, 전체체크숫자로 구성된 44자
2. 시각영역(VIZ)에서도 성명(영문), 여권번호, 국적(3자리 코드 또는 영문), 생년월일, 성별, 만료일, **발급일(Date of Issue / 발급일자)**을 함께 확인하여 추출하세요.
3. 발급일(passportIssueDate)은 읽을 수 없으면 절대 추측하지 말고 빈 문자열 ""로 두세요.
4. 날짜는 모두 YYYY-MM-DD 형식으로 반환하세요.
5. 성별(sex)은 "male", "female", "other" 중 하나로 반환하세요.
6. 위치 좌표(fieldLocations):
   - 각 항목 값을 실제로 읽은 이미지 번호(imageIndex, 0부터 시작)와 box_2d [ymin, xmin, ymax, xmax] (0~1000 정수)를 함께 반환하세요.
   - 빈 값이거나 위치를 확실히 알 수 없는 항목은 fieldLocations에서 생략하세요. 절대로 추측해서 좌표를 넣지 마세요.

[반환 JSON 형식 (마크다운 없이 순수 JSON 객체만)]
{
  "found": true,
  "mrzLine1": "",
  "mrzLine2": "",
  "surname": "",
  "givenNames": "",
  "fullName": "",
  "passportNumber": "",
  "nationality": "",
  "birthDate": "",
  "sex": "",
  "passportExpiryDate": "",
  "passportIssueDate": "",
  "fieldLocations": {
    "fullName": { "imageIndex": 0, "box_2d": [0, 0, 0, 0] },
    "passportNumber": { "imageIndex": 0, "box_2d": [0, 0, 0, 0] },
    "nationality": { "imageIndex": 0, "box_2d": [0, 0, 0, 0] },
    "birthDate": { "imageIndex": 0, "box_2d": [0, 0, 0, 0] },
    "sex": { "imageIndex": 0, "box_2d": [0, 0, 0, 0] },
    "passportExpiryDate": { "imageIndex": 0, "box_2d": [0, 0, 0, 0] },
    "passportIssueDate": { "imageIndex": 0, "box_2d": [0, 0, 0, 0] },
    "mrzLine1": { "imageIndex": 0, "box_2d": [0, 0, 0, 0] },
    "mrzLine2": { "imageIndex": 0, "box_2d": [0, 0, 0, 0] }
  }
}`;

function sendJson(res: any, statusCode: number, payload: any) {
  if (typeof res?.status === "function" && typeof res?.json === "function") {
    return res.status(statusCode).json(payload);
  }
  res.statusCode = statusCode;
  res.end(JSON.stringify(payload));
}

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
const RETRY_DELAYS = [1500, 4000, 8000];
const MAX_ADDITIONAL_RETRIES = 2;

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

function stripJsonCodeFence(raw: string): string {
  let clean = (raw || "").trim();
  if (clean.startsWith("```json")) {
    clean = clean.replace(/^```json\s*/i, "").replace(/\s*```$/, "");
  } else if (clean.startsWith("```")) {
    clean = clean.replace(/^```\s*/, "").replace(/\s*```$/, "");
  }
  return clean.trim();
}

function toInlineImagePart(dataUrl: string): { inlineData: { mimeType: string; data: string } } | null {
  if (!dataUrl || typeof dataUrl !== "string") return null;
  const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9\+\-\.]+);base64,(.+)$/);
  if (match) {
    return {
      inlineData: {
        mimeType: match[1] || "image/jpeg",
        data: match[2],
      },
    };
  }
  const cleanBase64 = dataUrl.replace(/^data:image\/[a-zA-Z0-9\+\-\.]+;base64,/, "");
  if (!cleanBase64) return null;
  return {
    inlineData: {
      mimeType: "image/jpeg",
      data: cleanBase64,
    },
  };
}

async function generateGeminiJson(
  ai: any,
  model: string,
  parts: any[]
): Promise<{ ok: true; data: any; modelUsed: string } | { ok: false; err: any }> {
  let lastErr: any = null;
  let attempt = 0;
  while (attempt <= MAX_ADDITIONAL_RETRIES) {
    attempt++;
    try {
      const response = await ai.models.generateContent({
        model,
        contents: [{ role: "user", parts }],
        config: {
          responseMimeType: "application/json",
        },
      });
      const rawText = (response.text || "").trim();
      if (!rawText) {
        lastErr = new Error("Empty OCR response");
        continue;
      }
      const cleanJson = stripJsonCodeFence(rawText);
      const parsed = JSON.parse(cleanJson);
      return { ok: true, data: parsed, modelUsed: model };
    } catch (err: any) {
      lastErr = err;
      const status = extractHttpStatus(err);
      if (status >= 400 && status < 500 && status !== 429) {
        break;
      }
      const isRetryable = status === 503 || status === 429;
      if (!isRetryable) {
        break;
      }
      if (attempt <= MAX_ADDITIONAL_RETRIES) {
        const waitMs = RETRY_DELAYS[attempt - 1] ?? 8000;
        await delay(waitMs);
        continue;
      }
      break;
    }
  }
  return { ok: false, err: lastErr };
}

function normalizeDetectedCardType(raw: any): DetectedCardType {
  const s = String(raw || "").trim();
  if (s.includes("거소") || s.toUpperCase().includes("OVERSEAS KOREAN")) {
    return "국내거소신고증";
  }
  if (s.includes("영주") || s.toUpperCase().includes("PERMANENT")) {
    return "영주증";
  }
  if (s.includes("외국인등록") || s.includes("등록증") || s.toUpperCase().includes("ALIEN") || s.toUpperCase().includes("RESIDENCE")) {
    return "외국인등록증";
  }
  return "알 수 없음";
}

function normalizeDetectedCardSide(raw: any): DetectedCardSide {
  const s = String(raw || "").trim().toLowerCase();
  if (s.includes("모두") || s.includes("both") || s.includes("양면") || (s.includes("앞") && s.includes("뒤"))) {
    return "앞뒤 모두";
  }
  if (s.includes("뒷") || s.includes("back")) {
    return "뒷면";
  }
  if (s.includes("앞") || s.includes("front")) {
    return "앞면";
  }
  return "앞면";
}

function normalizeRegDigits(reg?: string): string {
  return String(reg || "").replace(/\D/g, "");
}

function formatRegNumber(reg?: string): string {
  const d = normalizeRegDigits(reg);
  if (d.length === 13) return `${d.slice(0, 6)}-${d.slice(6)}`;
  return String(reg || "").trim();
}

function normalizeDateYmdDots(raw?: string): string {
  const s = String(raw || "").trim();
  if (!s) return "";
  const m = s.match(/(\d{4})[\.\-\/\s]+(\d{1,2})[\.\-\/\s]+(\d{1,2})/);
  if (m) {
    return `${m[1]}.${m[2].padStart(2, "0")}.${m[3].padStart(2, "0")}`;
  }
  const compact = s.replace(/\D/g, "");
  if (compact.length === 8) {
    return `${compact.slice(0, 4)}.${compact.slice(4, 6)}.${compact.slice(6, 8)}`;
  }
  return s;
}

function normalizeGenderKr(raw?: string): "" | "남성" | "여성" {
  const s = String(raw || "").trim().toUpperCase();
  if (!s) return "";
  if (s === "M" || s === "MALE" || s === "남" || s === "남성") return "남성";
  if (s === "F" || s === "FEMALE" || s === "여" || s === "여성") return "여성";
  return "";
}

function normalizeCompareName(raw?: string): string {
  return String(raw || "")
    .toUpperCase()
    .replace(/[^A-Z가-힣\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function areNamesClearlyDifferent(nameA: string, nameB: string): boolean {
  const a = normalizeCompareName(nameA);
  const b = normalizeCompareName(nameB);
  if (!a || !b) return false;
  if (a === b) return false;
  const compactA = a.replace(/\s/g, "");
  const compactB = b.replace(/\s/g, "");
  if (compactA === compactB || compactA.includes(compactB) || compactB.includes(compactA)) {
    return false;
  }
  const tokensA = new Set(a.split(" ").filter((t) => t.length >= 2));
  const tokensB = new Set(b.split(" ").filter((t) => t.length >= 2));
  if (tokensA.size === 0 || tokensB.size === 0) return false;
  let overlap = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) overlap++;
  }
  return overlap === 0;
}

function deriveFromRegistrationNumber(regDigits: string): {
  validFormat: boolean;
  expectedBirthDate: string;
  expectedGender: "남성" | "여성" | "";
} {
  if (regDigits.length !== 13) {
    return { validFormat: false, expectedBirthDate: "", expectedGender: "" };
  }
  const yy = parseInt(regDigits.slice(0, 2), 10);
  const mm = parseInt(regDigits.slice(2, 4), 10);
  const dd = parseInt(regDigits.slice(4, 6), 10);
  const g = parseInt(regDigits[6], 10);

  if (isNaN(yy) || isNaN(mm) || isNaN(dd) || isNaN(g) || mm < 1 || mm > 12 || dd < 1 || dd > 31) {
    return { validFormat: false, expectedBirthDate: "", expectedGender: "" };
  }

  let century = 1900;
  if (g === 3 || g === 4 || g === 7 || g === 8) century = 2000;
  else if (g === 9 || g === 0) century = 1800;

  const expectedBirthDate = `${century + yy}.${String(mm).padStart(2, "0")}.${String(dd).padStart(2, "0")}`;
  const expectedGender: "남성" | "여성" = g % 2 === 1 ? "남성" : "여성";
  return { validFormat: true, expectedBirthDate, expectedGender };
}

type Box2D = [number, number, number, number];
type FieldLocation = { imageIndex: number; box_2d: Box2D };

function normalizeBox2dServer(raw: any): Box2D | null {
  if (!Array.isArray(raw) || raw.length !== 4) return null;
  const nums = raw.map((v) => Number(v));
  if (nums.some((n) => !Number.isFinite(n))) return null;
  const clamp = (n: number) => Math.max(0, Math.min(1000, Math.round(n)));
  const ymin = clamp(nums[0]);
  const xmin = clamp(nums[1]);
  const ymax = clamp(nums[2]);
  const xmax = clamp(nums[3]);
  if (ymax <= ymin || xmax <= xmin) return null;
  if (ymax - ymin < 4 || xmax - xmin < 4) return null;
  return [ymin, xmin, ymax, xmax];
}

function normalizeFieldLocationsMap(
  rawLocations: any,
  defaultImageIndex: number,
  maxImageCount: number
): Record<string, FieldLocation> {
  const out: Record<string, FieldLocation> = {};
  if (!rawLocations || typeof rawLocations !== "object") return out;
  for (const [k, v] of Object.entries(rawLocations)) {
    if (!v) continue;
    let boxRaw: any = v;
    let idx = defaultImageIndex;
    if (!Array.isArray(v) && typeof v === "object") {
      boxRaw = (v as any).box_2d;
      if (typeof (v as any).imageIndex === "number" && Number.isFinite((v as any).imageIndex)) {
        idx = Math.floor((v as any).imageIndex);
      } else if (typeof (v as any).pageIndex === "number" && Number.isFinite((v as any).pageIndex)) {
        idx = Math.floor((v as any).pageIndex);
      }
    }
    const box = normalizeBox2dServer(boxRaw);
    if (!box) continue;
    if (idx < 0 || idx >= Math.max(1, maxImageCount)) continue;
    out[k] = { imageIndex: idx, box_2d: box };
  }
  return out;
}

function evaluateCardBatchResult(rawData: any, inputItems: Array<{ id: string }>) {
  const rawPages: any[] = Array.isArray(rawData?.pages)
    ? rawData.pages
    : rawData && typeof rawData === "object"
      ? [
          {
            id: inputItems[0]?.id || "item_0",
            ...rawData,
            side:
              rawData.side ||
              (rawData.hasFront && rawData.hasBack
                ? "앞뒤 모두"
                : rawData.hasBack && !rawData.hasFront
                  ? "뒷면"
                  : "앞면"),
          },
        ]
      : [];

  const pages = inputItems.map((item, idx) => {
    const matched =
      rawPages.find((p) => String(p?.id || "") === item.id) || rawPages[idx] || {};
    const side = normalizeDetectedCardSide(matched.side);
    const cardType = normalizeDetectedCardType(matched.cardType);
    const stayPeriodTable = Array.isArray(matched.stayPeriodTable)
      ? matched.stayPeriodTable.map((x: any) => String(x || "").trim()).filter(Boolean)
      : [];
    const addressHistoryTable = Array.isArray(matched.addressHistoryTable)
      ? matched.addressHistoryTable.map((x: any) => String(x || "").trim()).filter(Boolean)
      : [];
    const fieldLocations = normalizeFieldLocationsMap(
      matched.fieldLocations,
      idx,
      inputItems.length
    );

    return {
      id: item.id,
      cardType,
      side,
      fullName: String(matched.fullName || "").trim(),
      fullNameKor: String(matched.fullNameKor || "").trim(),
      registrationNumber: formatRegNumber(matched.registrationNumber),
      birthDate: normalizeDateYmdDots(matched.birthDate),
      nationality: String(matched.nationality || "").trim(),
      gender: normalizeGenderKr(matched.gender),
      visaType: String(matched.visaType || "").trim(),
      issueDate: normalizeDateYmdDots(matched.issueDate),
      stayStartDate: normalizeDateYmdDots(matched.stayStartDate),
      stayExpiryDate: normalizeDateYmdDots(matched.stayExpiryDate),
      customerAddress: String(matched.customerAddress || "").trim(),
      stayPeriodTable,
      addressHistoryTable,
      fieldLocations,
    };
  });

  // Check cross-person mismatch across pages
  const distinctRegs = Array.from(
    new Set(
      pages
        .map((p) => normalizeRegDigits(p.registrationNumber))
        .filter((d) => d.length === 13)
    )
  );
  const nonEmptyNames = pages.map((p) => p.fullName).filter(Boolean);

  let personMismatch = false;
  let personMismatchReason = "";
  if (distinctRegs.length > 1) {
    personMismatch = true;
    personMismatchReason =
      "업로드된 파일/페이지에서 서로 다른 등록번호가 감지되었습니다. 다른 사람의 신분증이 섞여 있어 자동으로 합치지 않았습니다.";
  } else if (nonEmptyNames.length > 1) {
    for (let i = 1; i < nonEmptyNames.length; i++) {
      if (areNamesClearlyDifferent(nonEmptyNames[0], nonEmptyNames[i])) {
        personMismatch = true;
        personMismatchReason =
          "업로드된 파일/페이지에서 서로 다른 성명이 감지되었습니다. 다른 사람의 신분증이 섞여 있어 자동으로 합치지 않았습니다.";
        break;
      }
    }
  }

  const hasFront = pages.some((p) => p.side === "앞면" || p.side === "앞뒤 모두");
  const hasBack = pages.some((p) => p.side === "뒷면" || p.side === "앞뒤 모두");

  // Detect primary cardType
  const frontCardType = pages.find(
    (p) => (p.side === "앞면" || p.side === "앞뒤 모두") && p.cardType !== "알 수 없음"
  )?.cardType;
  const anyCardType = pages.find((p) => p.cardType !== "알 수 없음")?.cardType;
  let detectedCardType: DetectedCardType = frontCardType || anyCardType || "알 수 없음";

  // Infer cardType from visaType if still unknown
  const firstVisa = pages.find((p) => p.visaType)?.visaType?.toUpperCase() || "";
  if (detectedCardType === "알 수 없음") {
    if (firstVisa.startsWith("F-4")) detectedCardType = "국내거소신고증";
    else if (firstVisa.startsWith("F-5")) detectedCardType = "영주증";
  }

  // Merge pages only when not mismatched
  const merged = {
    cardType: detectedCardType,
    hasFront,
    hasBack,
    detectedSides: [
      ...(hasFront ? ["front"] : []),
      ...(hasBack ? ["back"] : []),
    ],
    fullName: "",
    fullNameKor: "",
    registrationNumber: "",
    birthDate: "",
    nationality: "",
    gender: "",
    visaType: "",
    issueDate: "",
    stayStartDate: "",
    stayExpiryDate: "",
    customerAddress: "",
    stayPeriodTable: [] as string[],
    addressHistoryTable: [] as string[],
    fieldLocations: {} as Record<string, FieldLocation>,
  };

  if (!personMismatch) {
    for (let idx = 0; idx < pages.length; idx++) {
      const p = pages[idx];
      const includesFront = p.side === "앞면" || p.side === "앞뒤 모두";
      const includesBack = p.side === "뒷면" || p.side === "앞뒤 모두";
      const assignLoc = (key: string) => {
        if (!merged.fieldLocations[key] && p.fieldLocations?.[key]) {
          merged.fieldLocations[key] = p.fieldLocations[key];
        }
      };

      if (includesFront) {
        if (!merged.fullName && p.fullName) {
          merged.fullName = p.fullName;
          assignLoc("fullName");
        }
        if (!merged.fullNameKor && p.fullNameKor) {
          merged.fullNameKor = p.fullNameKor;
          assignLoc("fullNameKor");
        }
        if (!merged.registrationNumber && p.registrationNumber) {
          merged.registrationNumber = p.registrationNumber;
          assignLoc("registrationNumber");
        }
        if (!merged.birthDate && p.birthDate) {
          merged.birthDate = p.birthDate;
          assignLoc("birthDate");
        }
        if (!merged.nationality && p.nationality) {
          merged.nationality = p.nationality;
          assignLoc("nationality");
        }
        if (!merged.gender && p.gender) {
          merged.gender = p.gender;
          assignLoc("gender");
        }
        if (!merged.visaType && p.visaType) {
          merged.visaType = p.visaType;
          assignLoc("visaType");
        }
        if (!merged.issueDate && p.issueDate) {
          merged.issueDate = p.issueDate;
          assignLoc("issueDate");
        }
      }

      if (includesBack) {
        if (!merged.stayStartDate && p.stayStartDate) {
          merged.stayStartDate = p.stayStartDate;
          assignLoc("stayStartDate");
        }
        if (!merged.stayExpiryDate && p.stayExpiryDate) {
          merged.stayExpiryDate = p.stayExpiryDate;
          assignLoc("stayExpiryDate");
        }
        if (!merged.customerAddress && p.customerAddress) {
          merged.customerAddress = p.customerAddress;
          assignLoc("customerAddress");
        }
        if (p.stayPeriodTable.length > 0) {
          merged.stayPeriodTable = Array.from(
            new Set([...merged.stayPeriodTable, ...p.stayPeriodTable])
          );
          assignLoc("stayPeriodTable");
        }
        if (p.addressHistoryTable.length > 0) {
          merged.addressHistoryTable = Array.from(
            new Set([...merged.addressHistoryTable, ...p.addressHistoryTable])
          );
          assignLoc("addressHistoryTable");
        }
      }
    }
  }

  // Consistency & completeness checks
  const uncertainSet = new Set<string>();
  const consistencyWarnings: string[] = [];

  if (!personMismatch) {
    const regDigits = normalizeRegDigits(merged.registrationNumber);

    if (hasFront) {
      if (!merged.fullName && !merged.fullNameKor) uncertainSet.add("fullName");
      if (!merged.registrationNumber) {
        uncertainSet.add("registrationNumber");
      } else if (regDigits.length !== 13) {
        uncertainSet.add("registrationNumber");
        consistencyWarnings.push("등록번호가 13자리 형식이 아닙니다.");
      } else {
        const derived = deriveFromRegistrationNumber(regDigits);
        if (!derived.validFormat) {
          uncertainSet.add("registrationNumber");
          uncertainSet.add("birthDate");
          consistencyWarnings.push("등록번호의 생년월일 형식이 올바르지 않습니다.");
        } else {
          if (!merged.birthDate) {
            merged.birthDate = derived.expectedBirthDate;
          } else {
            const normBirth = merged.birthDate.replace(/\D/g, "");
            const normExp = derived.expectedBirthDate.replace(/\D/g, "");
            if (normBirth !== normExp) {
              uncertainSet.add("registrationNumber");
              uncertainSet.add("birthDate");
              consistencyWarnings.push("등록번호 앞 6자리와 생년월일이 일치하지 않습니다.");
            }
          }

          if (!merged.gender) {
            merged.gender = derived.expectedGender;
          } else if (merged.gender !== derived.expectedGender) {
            uncertainSet.add("registrationNumber");
            uncertainSet.add("gender");
            consistencyWarnings.push("등록번호 성별 자리와 성별이 일치하지 않습니다.");
          }
        }
      }

      if (!merged.birthDate) uncertainSet.add("birthDate");
      if (!merged.nationality) uncertainSet.add("nationality");
      if (!merged.visaType) uncertainSet.add("visaType");
      if (!merged.issueDate) uncertainSet.add("issueDate");
      if (!merged.gender) uncertainSet.add("gender");
    }

    if (hasBack) {
      // Permanent resident cards (영주증) may not have a stay expiry date in the stay table
      if (
        detectedCardType !== "영주증" &&
        !merged.stayExpiryDate &&
        merged.stayPeriodTable.length === 0
      ) {
        uncertainSet.add("stayExpiryDate");
      }
      if (!merged.customerAddress && merged.addressHistoryTable.length === 0) {
        uncertainSet.add("customerAddress");
      }
    }
  }

  const uncertainFields = Array.from(uncertainSet);
  const needsHigherModelRetry =
    !personMismatch &&
    (uncertainFields.length > 0 || (hasFront && detectedCardType === "알 수 없음"));

  return {
    pages,
    merged,
    detectedCardType,
    personMismatch,
    personMismatchReason,
    uncertainFields,
    consistencyWarnings,
    needsHigherModelRetry,
  };
}

// --- Server-side MRZ check digit verification for Passport action ---
function mrzCheckDigit(str: string): number {
  const weights = [7, 3, 1];
  let sum = 0;
  for (let i = 0; i < str.length; i++) {
    const c = str[i];
    let v = 0;
    if (c >= "0" && c <= "9") v = parseInt(c, 10);
    else if (c >= "A" && c <= "Z") v = c.charCodeAt(0) - 65 + 10;
    else v = 0;
    sum += v * weights[i % 3];
  }
  return sum % 10;
}

function validatePassportMrzLines(line1Raw: string, line2Raw: string): {
  hasMrz: boolean;
  allValid: boolean;
  line1: string;
  line2: string;
} {
  const line1 = String(line1Raw || "").toUpperCase().replace(/[^A-Z0-9<]/g, "").slice(0, 44);
  const line2 = String(line2Raw || "").toUpperCase().replace(/[^A-Z0-9<]/g, "").slice(0, 44);
  if (line1.length !== 44 || line2.length !== 44 || !line1.startsWith("P")) {
    return { hasMrz: false, allValid: false, line1, line2 };
  }
  const pNo = line2.slice(0, 9);
  const pCheck = parseInt(line2[9], 10);
  const dob = line2.slice(13, 19);
  const dobCheck = parseInt(line2[19], 10);
  const exp = line2.slice(21, 27);
  const expCheck = parseInt(line2[27], 10);
  const personal = line2.slice(28, 42);
  const personalCheck = line2[42];
  const compCheck = parseInt(line2[43], 10);

  const okP = !isNaN(pCheck) && mrzCheckDigit(pNo) === pCheck;
  const okDob = !isNaN(dobCheck) && mrzCheckDigit(dob) === dobCheck;
  const okExp = !isNaN(expCheck) && mrzCheckDigit(exp) === expCheck;
  const compStr = pNo + line2[9] + dob + line2[19] + exp + line2[27] + personal + personalCheck;
  const okComp = !isNaN(compCheck) && mrzCheckDigit(compStr) === compCheck;

  return {
    hasMrz: true,
    allValid: okP && okDob && okExp && okComp,
    line1,
    line2,
  };
}

function formatGeminiFailureMessage(err: any, fallback: string): string {
  const rawErrMsg = err?.message || fallback;
  let msg = rawErrMsg;
  try {
    if (rawErrMsg.includes("{") && rawErrMsg.includes("}")) {
      const parsed = JSON.parse(rawErrMsg);
      if (parsed?.error?.message) {
        msg = parsed.error.message;
      }
    }
  } catch {}

  if (msg.includes("503") || msg.includes("UNAVAILABLE") || msg.includes("high demand")) {
    return "정밀 인식 서버에 일시적인 사용량 급증(503)이 발생했습니다. 잠시 후 다시 시도해 주세요.";
  }
  if (msg.includes("429") || msg.includes("RESOURCE_EXHAUSTED") || msg.includes("quota")) {
    return "정밀 인식 요청 한도를 일시적으로 초과했습니다. 잠시 후 다시 시도해 주세요.";
  }
  return msg;
}

export default async function handler(req: any, res: any) {
  const startTime = Date.now();

  if (res && typeof res.setHeader === "function") {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
  }

  if (req.method === "OPTIONS") {
    return sendJson(res, 200, { success: true });
  }

  if (req.method !== "POST") {
    return sendJson(res, 405, {
      success: false,
      error: "Method Not Allowed",
      message: "POST 요청만 허용됩니다.",
    });
  }

  // Enforce Firebase login & Firestore staff approval before touching AI
  const existingAuth = (req as any).staffAuth;
  const authResult = existingAuth?.ok ? existingAuth : await verifyStaffRequest(req);
  if (!authResult.ok) {
    return sendStaffAuthError(res, authResult);
  }
  const permCtx = await loadServerPermissionContext(req, authResult);
  if (
    !requireAnyPermission(
      res,
      permCtx,
      [
        { menu: "task-list", action: "create" },
        { menu: "task-list", action: "edit" },
        { menu: "customer-list", action: "create" },
        { menu: "customer-list", action: "edit" },
        { menu: "immigration-tasks", action: "create" },
        { menu: "immigration-tasks", action: "edit" },
        { menu: "adminSettings", action: "edit" },
      ],
      "문서 인식(OCR) 실행 권한이 없습니다."
    )
  ) {
    return;
  }

  try {
    const body = await parseJsonBody(req);
    const urlObj = new URL(req.url || "", "http://localhost");
    const rawPathname = String((req as any).originalUrl || req.url || "").split("?")[0];
    const queryAction = String(urlObj.searchParams.get("action") || "").trim().toUpperCase();
    const action = (
      body.action ||
      queryAction ||
      (rawPathname.includes("recognize-region")
        ? "RECOGNIZE_REGION"
        : rawPathname.includes("stream-checklist-full")
          ? "STREAM_CHECKLIST_FULL"
          : rawPathname.includes("card")
            ? "CARD"
            : rawPathname.includes("checklist")
              ? "CHECKLIST"
              : "") ||
      (body.items || body.cardType || body.frontDataUrl || body.backDataUrl ? "CARD" : "CHECKLIST")
    ).toUpperCase();

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      if (action === "STREAM_CHECKLIST_FULL") {
        res.setHeader("Content-Type", "text/event-stream");
        res.setHeader("Cache-Control", "no-cache");
        res.setHeader("Connection", "keep-alive");
        res.write(`data: ${JSON.stringify({ error: "GEMINI_API_KEY is not configured on server." })}\n\n`);
        res.end();
        return;
      }
      return sendJson(res, 503, {
        success: false,
        error: "GEMINI_API_KEY is not configured on server.",
        message: "서버 환경변수에 GEMINI_API_KEY가 설정되어 있지 않습니다.",
      });
    }

    const { GoogleGenAI } = await import("@google/genai");
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });

    // --- Action: RECOGNIZE_REGION (mirrors POST /api/ocr/recognize-region) ---
    if (action === "RECOGNIZE_REGION") {
      const { imageBase64, fieldKey, fieldLabel, fieldType, recognitionMode, choiceOptions } = body;
      if (!imageBase64 || typeof imageBase64 !== "string") {
        return sendJson(res, 400, { error: "Missing imageBase64" });
      }

      const cleanBase64 = imageBase64.replace(/^data:image\/[a-zA-Z0-9\+\-\.]+;base64,/, "");
      const isChoiceMode =
        recognitionMode === "choice" || fieldType === "choice" || fieldType === "checkbox";
      const optionsText =
        Array.isArray(choiceOptions) && choiceOptions.length > 0 ? choiceOptions.join(", ") : "";

      const prompt = isChoiceMode
        ? `이 이미지는 한국 행정/비자 서식 및 구직자 체크리스트의 [${fieldLabel || fieldKey}] 항목에서 크롭한 영역 이미지입니다.
이 항목은 [선택/체크/마킹 인식] 모드입니다.
${optionsText ? `선택 가능한 옵션 목록: [${optionsText}]` : ""}

[인식 지침]
1. 이미지 내의 체크박스(V, X 마킹, 색칠, 칠해진 네모), 동그라미(O), 밑줄, 펜 마킹을 정밀하게 분석하세요.
2. 선택/체크/동그라미 표시된 옵션의 정확한 텍스트를 반환하세요.
3. 여러 개가 선택/체크되어 있는 경우(예: 휴일에서 '일요일'과 '공휴일 (유급)' 등): 선택된 항목들을 쉼표(,)나 괄호 형식으로 연결하여 모두 반환하세요 (예: '일요일, 공휴일(유급)').
4. 예시:
   - '남' / '여' 중 동그라미나 체크된 항목 -> '남' 또는 '여'
   - '결혼' / '미혼' 앞 체크박스 중 체크된 항목 -> '결혼' 또는 '미혼' (동반가족 추가 손글씨 메모가 있다면 '결혼 (배우자 1, 자녀 1)' 형태로 포함)
   - '휴일' 항목 -> '일요일, 공휴일 (유급)' 또는 체크된 요일/항목들
   - '기타'에 손글씨 메모가 있으면 -> '기타 (메모내용)'
   - '유' / '무' 앞 체크박스 -> '유' 또는 '무'
   - '상' / '중' / '하' -> 체크된 등급
5. 아무런 표시나 마킹이 없는 완전한 공란일 경우 빈 문자열 "" 만 반환하세요.
6. 설명, 따옴표, 주석 없이 판별된 결과 텍스트만 한 줄로 출력하세요.`
        : `이 이미지는 한국 행정/비자 서식 및 구직자 체크리스트의 [${fieldLabel || fieldKey}] 항목에서 크롭한 영역 이미지입니다.
이 항목은 [텍스트 / 손글씨 판독] 모드입니다.
이미지 내의 텍스트(손글씨, 볼펜 자국, 숫자, 인쇄체)를 정확히 판독하여 다른 설명 없이 오직 판독된 텍스트만 한 줄로 반환해주세요.
- 항목명: ${fieldLabel || fieldKey} (필드 유형: ${fieldType || "text"})
- 신장/키 항목: '164 cm' 또는 '164' 처럼 손글씨 3자리 숫자를 빠짐없이 정확히 판독하세요.
- 체중/몸무게 항목: '76 kg' 또는 '76' 처럼 손글씨 2~3자리 숫자를 정확히 판독하세요.
- 날짜 항목인 경우: 손글씨 숫자(예: 2026.08.19 또는 2026-08-19 등)를 읽고 YYYY-MM-DD 또는 YYYY.MM.DD 형식으로 반환하세요.
- 손글씨 숫자 필드(주민번호, 전화번호, 금액 등): 손글씨 숫자를 정확하게 판독하세요.
- 글씨가 전혀 없는 빈칸이면 빈 문자열 "" 만 반환하세요.
- 마크다운 따옴표(\`\`\`), 주석, 접두사 없이 인식된 값만 출력하세요.`;

      let extractedText = "";
      let lastErr: any = null;
      let callSucceeded = false;
      const regionRetryDelays = [2000, 5000, 10000];
      const maxRegionRetries = 3;

      let attempt = 0;
      while (attempt <= maxRegionRetries) {
        attempt++;
        try {
          const response = await ai.models.generateContent({
            model: GEMINI_OCR_MODEL,
            contents: [
              {
                role: "user",
                parts: [
                  {
                    inlineData: {
                      mimeType: "image/png",
                      data: cleanBase64,
                    },
                  },
                  { text: prompt },
                ],
              },
            ],
          });
          extractedText = (response.text || "").trim().replace(/^["'`]|["'`]$/g, "");
          callSucceeded = true;
          break;
        } catch (err: any) {
          lastErr = err;
          const status = extractHttpStatus(err);
          if (status >= 400 && status < 500 && status !== 429) {
            break;
          }
          const isRetryable = status === 503 || status === 429;
          if (!isRetryable) {
            break;
          }
          if (attempt <= maxRegionRetries) {
            const waitMs = regionRetryDelays[attempt - 1] ?? 10000;
            await delay(waitMs);
            continue;
          }
          break;
        }
      }

      if (!callSucceeded && lastErr) {
        const msg = formatGeminiFailureMessage(lastErr, "정밀 인식에 실패했습니다.");
        return sendJson(res, 500, { error: msg });
      }

      return sendJson(res, 200, {
        status: "ok",
        text: extractedText,
        engine: "정밀 인식",
      });
    }

    // --- Action: STREAM_CHECKLIST_FULL (SSE stream, mirrors POST /api/ocr/stream-checklist-full) ---
    if (action === "STREAM_CHECKLIST_FULL") {
      res.setHeader("Content-Type", "text/event-stream");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Connection", "keep-alive");

      const { imageBase64 } = body;
      if (!imageBase64 || typeof imageBase64 !== "string") {
        res.write(`data: ${JSON.stringify({ error: "Missing imageBase64 parameter" })}\n\n`);
        res.end();
        return;
      }

      const imgPart = toInlineImagePart(imageBase64);
      if (!imgPart) {
        res.write(`data: ${JSON.stringify({ error: "Invalid imageBase64 parameter" })}\n\n`);
        res.end();
        return;
      }

      const streamPrompt = `이 이미지는 한국 행정/비자 업무용 '구직자 체크리스트' 서식 스캔본/사진입니다.
서식에 기재된 인적사항, 체류정보, 학력, 직전/이전 근무처 경력, 근무 희망조건, 특이사항 등 모든 항목(46개 항목)을 판독하여 아래 지정된 JSON 키 구조에 맞춰 한꺼번에 추출해주세요.

[구조화 판독 지침]
1. 텍스트 및 손글씨: 한글, 영어, 숫자, 서명, 볼펜 자국을 정확하게 정밀 인식하세요.
2. 체크박스 / 동그라미(O) 선택: 체크표시(V, X, O 동그라미 마킹)된 옵션 텍스트를 인식하세요 (예: 성별 -> "남" 또는 "여", 결혼여부 -> "결혼" 또는 "미혼", 운전면허 -> "유" 또는 "무").
3. 작성된 내용이 전혀 없거나 공란인 필드는 빈 문자열 ""로 설정하세요.
4. 설명이나 마크다운 문법 없이 오직 순수한 JSON 객체 하나만 출력하세요.

[JSON 출력 키 목록]
${CHECKLIST_PROMPT_KEYS}`;

      let streamStarted = false;
      try {
        const responseStream = await ai.models.generateContentStream({
          model: GEMINI_OCR_MODEL,
          contents: [
            {
              role: "user",
              parts: [imgPart, { text: streamPrompt }],
            },
          ],
          config: {
            responseMimeType: "application/json",
          },
        });

        streamStarted = true;
        res.write(`data: ${JSON.stringify({ event: "start", model: GEMINI_OCR_MODEL })}\n\n`);

        for await (const chunk of responseStream) {
          if (chunk.text) {
            res.write(`data: ${JSON.stringify({ event: "chunk", text: chunk.text })}\n\n`);
          }
        }

        res.write(`data: ${JSON.stringify({ event: "done" })}\n\n`);
        res.end();
        return;
      } catch (err: any) {
        console.warn(`[Unified OCR: STREAM_CHECKLIST_FULL] Model ${GEMINI_OCR_MODEL} failed:`, err?.message || err);
        const msg = formatGeminiFailureMessage(err, "정밀 인식에 실패했습니다.");
        if (!streamStarted) {
          res.write(`data: ${JSON.stringify({ error: msg })}\n\n`);
        } else {
          res.write(`data: ${JSON.stringify({ error: msg })}\n\n`);
        }
        res.end();
        return;
      }
    }

    // --- Action: CARD (Auto CardType & Side Detection + Consistency Retry) ---
    if (action === "CARD") {
      const inputItems: Array<{ id: string; dataUrl: string; label?: string }> = [];

      if (Array.isArray(body.items) && body.items.length > 0) {
        body.items.forEach((it: any, idx: number) => {
          if (it && typeof it.dataUrl === "string" && it.dataUrl.trim()) {
            inputItems.push({
              id: String(it.id || `item_${idx}`),
              dataUrl: it.dataUrl,
              label: typeof it.label === "string" ? it.label : undefined,
            });
          }
        });
      } else {
        // Legacy payload compatibility
        const legacyImgs: Array<{ id: string; dataUrl?: string }> = [
          { id: "front", dataUrl: body.frontDataUrl },
          { id: "front_rot", dataUrl: body.frontDataUrlRotated },
          { id: "back", dataUrl: body.backDataUrl },
          { id: "back_rot", dataUrl: body.backDataUrlRotated },
        ];
        for (const item of legacyImgs) {
          if (item.dataUrl && typeof item.dataUrl === "string") {
            inputItems.push({ id: item.id, dataUrl: item.dataUrl });
          }
        }
        if (inputItems.length === 0 && typeof body.imageBase64 === "string" && body.imageBase64) {
          inputItems.push({ id: "single", dataUrl: body.imageBase64 });
        }
      }

      if (inputItems.length === 0) {
        return sendJson(res, 400, {
          success: false,
          error: "Missing image parameters",
          message: "이미지 데이터가 전송되지 않았습니다.",
        });
      }

      const parts: any[] = [];
      for (let i = 0; i < inputItems.length; i++) {
        const item = inputItems[i];
        const imgPart = toInlineImagePart(item.dataUrl);
        if (!imgPart) continue;
        parts.push({
          text: `[항목 ${i + 1}] id: "${item.id}"`,
        });
        parts.push(imgPart);
      }
      parts.push({ text: CARD_BATCH_PROMPT });

      console.log(
        `[Unified OCR: CARD] Start model=${GEMINI_OCR_MODEL} items=${inputItems.length}`
      );

      let primaryRes = await generateGeminiJson(ai, GEMINI_OCR_MODEL, parts);
      let modelUsed = GEMINI_OCR_MODEL;
      let usedHigherModel = false;

      if (!primaryRes.ok) {
        // Fallback once to higher-tier Flash if primary failed completely
        const retryRes = await generateGeminiJson(ai, GEMINI_HIGHER_FLASH_MODEL, parts);
        if (!retryRes.ok) {
          const msg = formatGeminiFailureMessage(retryRes.err || primaryRes.err, "신분증 정밀 인식에 실패했습니다.");
          return sendJson(res, 502, {
            success: false,
            error: msg,
            message: msg,
          });
        }
        primaryRes = retryRes;
        modelUsed = GEMINI_HIGHER_FLASH_MODEL;
        usedHigherModel = true;
      }

      let evaluated = evaluateCardBatchResult(primaryRes.data, inputItems);

      // Automatic single retry with higher-tier Flash on inconsistency or missing required fields
      if (!usedHigherModel && evaluated.needsHigherModelRetry) {
        console.log(
          `[Unified OCR: CARD] Retrying once with higher Flash model=${GEMINI_HIGHER_FLASH_MODEL} uncertainCount=${evaluated.uncertainFields.length}`
        );
        const retryRes = await generateGeminiJson(ai, GEMINI_HIGHER_FLASH_MODEL, parts);
        if (retryRes.ok) {
          const retryEvaluated = evaluateCardBatchResult(retryRes.data, inputItems);
          const primaryScore =
            evaluated.uncertainFields.length +
            (evaluated.detectedCardType === "알 수 없음" ? 2 : 0);
          const retryScore =
            retryEvaluated.uncertainFields.length +
            (retryEvaluated.detectedCardType === "알 수 없음" ? 2 : 0);
          if (retryScore <= primaryScore) {
            evaluated = retryEvaluated;
            modelUsed = GEMINI_HIGHER_FLASH_MODEL;
            usedHigherModel = true;
          }
        }
      }

      const elapsed = Date.now() - startTime;
      console.log(
        `[Unified OCR: CARD] Completed model=${modelUsed} items=${inputItems.length} uncertain=${evaluated.uncertainFields.length} mismatch=${evaluated.personMismatch} elapsedMs=${elapsed}`
      );

      return sendJson(res, 200, {
        success: true,
        status: "ok",
        engine: usedHigherModel ? "ai_flash_higher" : "ai_lite",
        engineName: "정밀 인식",
        data: {
          ...evaluated.merged,
          pages: evaluated.pages,
          detectedCardType: evaluated.detectedCardType,
          personMismatch: evaluated.personMismatch,
          personMismatchReason: evaluated.personMismatchReason,
          uncertainFields: evaluated.uncertainFields,
          consistencyWarnings: evaluated.consistencyWarnings,
          usedHigherModel,
        },
        executionTimeMs: elapsed,
        modelUsed,
      });
    }

    // --- Action: PASSPORT (AI Fallback when browser Tesseract fails) ---
    if (action === "PASSPORT") {
      const images: string[] = Array.isArray(body.images)
        ? body.images.filter((x: any) => typeof x === "string" && x.trim())
        : typeof body.imageBase64 === "string" && body.imageBase64.trim()
          ? [body.imageBase64]
          : [];

      if (images.length === 0) {
        return sendJson(res, 400, {
          success: false,
          error: "Missing passport image",
          message: "여권 이미지가 전송되지 않았습니다.",
        });
      }

      const parts: any[] = [];
      for (let i = 0; i < images.length; i++) {
        const imgPart = toInlineImagePart(images[i]);
        if (!imgPart) continue;
        if (images.length > 1) {
          parts.push({ text: `[페이지 ${i + 1}]` });
        }
        parts.push(imgPart);
      }
      parts.push({ text: PASSPORT_PROMPT });

      console.log(`[Unified OCR: PASSPORT] Start model=${GEMINI_OCR_MODEL} pages=${images.length}`);

      let result = await generateGeminiJson(ai, GEMINI_OCR_MODEL, parts);
      let modelUsed = GEMINI_OCR_MODEL;
      let usedHigherModel = false;

      if (!result.ok) {
        const retry = await generateGeminiJson(ai, GEMINI_HIGHER_FLASH_MODEL, parts);
        if (!retry.ok) {
          const msg = formatGeminiFailureMessage(retry.err || result.err, "여권 정밀 인식에 실패했습니다.");
          return sendJson(res, 502, {
            success: false,
            error: msg,
            message: msg,
          });
        }
        result = retry;
        modelUsed = GEMINI_HIGHER_FLASH_MODEL;
        usedHigherModel = true;
      }

      let passportData = result.data || {};
      let mrzCheck = validatePassportMrzLines(passportData.mrzLine1, passportData.mrzLine2);

      // Retry once with higher-tier Flash if MRZ missing or check digits failed
      if (!usedHigherModel && (!mrzCheck.hasMrz || !mrzCheck.allValid)) {
        console.log(`[Unified OCR: PASSPORT] Retrying once with higher Flash model=${GEMINI_HIGHER_FLASH_MODEL}`);
        const retry = await generateGeminiJson(ai, GEMINI_HIGHER_FLASH_MODEL, parts);
        if (retry.ok && retry.data) {
          const retryMrz = validatePassportMrzLines(retry.data.mrzLine1, retry.data.mrzLine2);
          if (retryMrz.allValid || (!mrzCheck.hasMrz && retryMrz.hasMrz) || (!passportData.found && retry.data.found)) {
            passportData = retry.data;
            mrzCheck = retryMrz;
            modelUsed = GEMINI_HIGHER_FLASH_MODEL;
            usedHigherModel = true;
          }
        }
      }

      const elapsed = Date.now() - startTime;
      console.log(
        `[Unified OCR: PASSPORT] Completed model=${modelUsed} pages=${images.length} mrzFound=${mrzCheck.hasMrz} mrzValid=${mrzCheck.allValid} elapsedMs=${elapsed}`
      );

      const passportLocations = normalizeFieldLocationsMap(
        passportData.fieldLocations,
        0,
        images.length
      );

      return sendJson(res, 200, {
        success: true,
        status: "ok",
        engine: usedHigherModel ? "ai_flash_higher" : "ai_lite",
        data: {
          found: Boolean(passportData.found ?? (mrzCheck.hasMrz || passportData.passportNumber || passportData.fullName)),
          mrzLine1: mrzCheck.line1 || String(passportData.mrzLine1 || "").trim(),
          mrzLine2: mrzCheck.line2 || String(passportData.mrzLine2 || "").trim(),
          surname: String(passportData.surname || "").trim(),
          givenNames: String(passportData.givenNames || "").trim(),
          fullName: String(passportData.fullName || "").trim(),
          passportNumber: String(passportData.passportNumber || "").trim(),
          nationality: String(passportData.nationality || "").trim(),
          birthDate: String(passportData.birthDate || "").trim(),
          sex: String(passportData.sex || "").trim(),
          passportExpiryDate: String(passportData.passportExpiryDate || "").trim(),
          passportIssueDate: String(passportData.passportIssueDate || "").trim(),
          fieldLocations: passportLocations,
          usedHigherModel,
        },
        executionTimeMs: elapsed,
        modelUsed,
      });
    }

    // --- Action: CHECKLIST ---
    const { imageBase64 } = body;
    if (!imageBase64) {
      return sendJson(res, 400, {
        success: false,
        error: "Missing imageBase64 parameter",
        message: "이미지 데이터(imageBase64)가 전송되지 않았습니다.",
      });
    }

    const imgPart = toInlineImagePart(imageBase64);
    if (!imgPart) {
      return sendJson(res, 400, {
        success: false,
        error: "Invalid imageBase64 parameter",
        message: "올바른 이미지 데이터가 아닙니다.",
      });
    }

    const prompt = `이 이미지는 한국 구직자 체크리스트 서식입니다. 46개 모든 항목을 정확하게 파싱하여 지정된 JSON 키로 반환하세요.
또한 각 항목 값을 실제로 읽은 정확한 위치가 확실한 경우에만 별도의 "_fieldLocations" 객체에 키별 [ymin, xmin, ymax, xmax] (0~1000 정수) 좌표를 넣어주세요. 빈 값이거나 위치를 확실히 알 수 없으면 "_fieldLocations"에서 생략하세요(추측 금지).
[JSON 키]
${CHECKLIST_PROMPT_KEYS}`;

    console.log(`[Unified OCR: CHECKLIST] Start model=${GEMINI_OCR_MODEL}`);

    const checklistRes = await generateGeminiJson(ai, GEMINI_OCR_MODEL, [imgPart, { text: prompt }]);
    if (!checklistRes.ok) {
      const msg = formatGeminiFailureMessage(
        checklistRes.err,
        "정밀 인식 서버 호출에 실패했습니다."
      );
      return sendJson(res, 502, {
        success: false,
        error: msg,
        message: msg,
      });
    }

    const rawChecklist: Record<string, any> =
      checklistRes.data && typeof checklistRes.data === "object" ? checklistRes.data : {};
    const { _fieldLocations, ...restChecklistFields } = rawChecklist;
    const checklistFieldLocations = normalizeFieldLocationsMap(_fieldLocations, 0, 1);
    const parsedData: Record<string, string> = restChecklistFields as Record<string, string>;

    const elapsed = Date.now() - startTime;
    console.log(
      `[Unified OCR: CHECKLIST] Completed model=${GEMINI_OCR_MODEL} elapsedMs=${elapsed}`
    );

    return sendJson(res, 200, {
      success: true,
      status: "ok",
      engine: "ai_lite",
      engineName: "정밀 인식",
      data: normalizeWorkShift(parsedData),
      fieldLocations: checklistFieldLocations,
      executionTimeMs: elapsed,
      apiCalls: { vision: 0, gemini: 1, drive: 0 },
      modelUsed: GEMINI_OCR_MODEL,
    });
  } catch (err: any) {
    console.error("[Unified OCR Handler Error] status=500");
    return sendJson(res, 500, {
      success: false,
      error: "OCR 처리 중 서버 오류가 발생했습니다.",
      message: "OCR 처리 중 서버 오류가 발생했습니다.",
    });
  }
}
