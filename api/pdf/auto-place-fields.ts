import {
  verifyStaffRequest,
  requireStaffRole,
  sendStaffAuthError,
} from "../../server/auth/verifyStaffRequest.js";

const MAX_RAW_BODY_BYTES = 14 * 1024 * 1024; // 14MB safety cap
const MAX_BASE64_CHARS = 12 * 1024 * 1024; // ~9MB decoded image max

function sendJson(res: any, statusCode: number, payload: any) {
  if (typeof res?.status === "function" && typeof res?.json === "function") {
    return res.status(statusCode).json(payload);
  }
  if (res && typeof res.setHeader === "function") {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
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
  } catch {
    // ignore parse errors
  }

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

async function parseJsonBody(req: any): Promise<{ ok: true; body: any } | { ok: false; status: number; error: string }> {
  if (req.body && typeof req.body === "object") {
    return { ok: true, body: req.body };
  }
  if (typeof req.body === "string") {
    if (Buffer.byteLength(req.body, "utf8") > MAX_RAW_BODY_BYTES) {
      return { ok: false, status: 413, error: "요청 크기가 허용 한도를 초과했습니다." };
    }
    if (!req.body.trim()) return { ok: true, body: {} };
    try {
      return { ok: true, body: JSON.parse(req.body) };
    } catch {
      return { ok: false, status: 400, error: "올바른 JSON 요청 본문이 아닙니다." };
    }
  }

  return new Promise((resolve) => {
    let raw = "";
    let totalBytes = 0;
    let settled = false;

    const finish = (result: { ok: true; body: any } | { ok: false; status: number; error: string }) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    req.on("data", (chunk: any) => {
      if (settled) return;
      const chunkBuf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), "utf8");
      totalBytes += chunkBuf.length;
      if (totalBytes > MAX_RAW_BODY_BYTES) {
        finish({ ok: false, status: 413, error: "요청 크기가 허용 한도를 초과했습니다." });
        return;
      }
      raw += chunkBuf.toString("utf8");
    });

    req.on("end", () => {
      if (settled) return;
      if (!raw.trim()) {
        finish({ ok: true, body: {} });
        return;
      }
      try {
        finish({ ok: true, body: JSON.parse(raw) });
      } catch {
        finish({ ok: false, status: 400, error: "올바른 JSON 요청 본문이 아닙니다." });
      }
    });

    req.on("error", () => {
      finish({ ok: false, status: 400, error: "요청 본문을 읽는 중 오류가 발생했습니다." });
    });
  });
}

export default async function handler(req: any, res: any) {
  if (res && typeof res.setHeader === "function") {
    res.setHeader("Content-Type", "application/json; charset=utf-8");
  }

  if (req.method === "OPTIONS") {
    return sendJson(res, 200, { success: true });
  }

  if (req.method !== "POST") {
    return sendJson(res, 405, {
      error: "POST 요청만 허용됩니다.",
    });
  }

  // Enforce staff Firebase login + admin-only role before any AI call
  const authResult = await verifyStaffRequest(req);
  if (!authResult.ok && "status" in authResult) {
    return sendStaffAuthError(res, authResult);
  }
  if (!authResult.ok) {
    return sendJson(res, 401, { error: "로그인이 필요합니다." });
  }
  if (!requireStaffRole(res, authResult, ["admin"])) {
    return;
  }

  try {
    const parsedBody = await parseJsonBody(req);
    if ("error" in parsedBody) {
      return sendJson(res, parsedBody.status, { error: parsedBody.error });
    }

    const {
      imageBase64,
      mimeType,
      pageIndex,
      pageWidth,
      pageHeight,
      pdfWidth,
      pdfHeight,
      availableBindings,
      allowCustomInputs,
    } = parsedBody.body || {};

    if (typeof imageBase64 !== "string" || imageBase64.trim().length < 50) {
      return sendJson(res, 400, { error: "유효한 PDF 페이지 이미지가 필요합니다." });
    }

    const cleanBase64 = imageBase64
      .trim()
      .replace(/^data:image\/(png|jpeg|jpg);base64,/, "");

    if (cleanBase64.length > MAX_BASE64_CHARS || !/^[A-Za-z0-9+/=\s]+$/.test(cleanBase64)) {
      return sendJson(res, 400, { error: "이미지 크기가 너무 크거나 형식이 올바르지 않습니다." });
    }

    const resolvedMimeType =
      mimeType === "image/jpeg" || mimeType === "image/jpg" ? "image/jpeg" : "image/png";

    const resolvedPageIndex = Number(pageIndex);
    if (!Number.isInteger(resolvedPageIndex) || resolvedPageIndex < 0 || resolvedPageIndex > 100) {
      return sendJson(res, 400, { error: "유효하지 않은 페이지 번호입니다." });
    }

    const w = Number(pdfWidth ?? pageWidth);
    const h = Number(pdfHeight ?? pageHeight);
    if (!Number.isFinite(w) || w <= 0 || !Number.isFinite(h) || h <= 0) {
      return sendJson(res, 400, { error: "유효하지 않은 PDF 페이지 크기입니다." });
    }

    const rawBindings = Array.isArray(availableBindings) ? availableBindings : [];
    if (rawBindings.length === 0) {
      return sendJson(res, 400, { error: "매핑 가능한 항목 목록이 비어 있습니다." });
    }

    const sanitizedBindings = rawBindings
      .slice(0, 200)
      .filter((b: any) => b && typeof b.key === "string" && b.key.trim().length > 0)
      .map((b: any) => ({
        key: String(b.key).trim().slice(0, 120),
        labelKo: typeof b.labelKo === "string" ? b.labelKo.trim().slice(0, 80) : "",
        categoryKo: typeof b.categoryKo === "string" ? b.categoryKo.trim().slice(0, 40) : "",
        type:
          b.type === "image" || b.type === "check" ? (b.type as "image" | "check") : ("text" as const),
      }));

    if (sanitizedBindings.length === 0) {
      return sendJson(res, 400, { error: "매핑 가능한 항목 목록이 비어 있습니다." });
    }

    const allowedKeyMap = new Map<string, { labelKo: string; type: "text" | "check" | "image" }>();
    for (const b of sanitizedBindings) {
      allowedKeyMap.set(b.key, { labelKo: b.labelKo, type: b.type });
    }
    const canUseCustom = Boolean(allowCustomInputs);

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      return sendJson(res, 503, { error: "서버에 GEMINI_API_KEY가 설정되어 있지 않습니다." });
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

    const bindingCatalogText = sanitizedBindings
      .map((b) => `- ${b.key} | ${b.labelKo} | ${b.categoryKo} | ${b.type}`)
      .join("\n");

    const customRuleText = canUseCustom
      ? `- 위 목록에 딱 맞는 항목이 없는 빈칸은 bindingKey를 "custom_input"(글자 빈칸) 또는 "custom_check"(체크박스)로 지정하고, labelKo에 서식에 인쇄된 한국어 항목 이름을 짧게 적어주세요.`
      : `- 반드시 위 목록에 존재하는 key만 bindingKey로 사용하세요. 확신이 없거나 애매한 빈칸은 억지로 채우지 말고 생략하거나 confidence를 "low"로 표시하세요.`;

    const prompt = `이 이미지는 한국 행정/출입국/노무 관련 **빈 서식 PDF의 ${resolvedPageIndex + 1}페이지**입니다. (고객 정보는 포함되어 있지 않습니다.)
서식에 인쇄된 라벨을 읽고, 사람이 나중에 글자·체크·서명·도장을 채워 넣어야 할 **실제 입력 빈칸 영역**의 위치와 가장 잘 맞는 항목(bindingKey)을 찾아 JSON으로 반환하세요.

[사용 가능한 항목 목록: key | 한국어명 | 분류 | 유형(text/check/image)]
${bindingCatalogText}

[탐지 및 좌표 규칙]
1. box_2d는 이미지 좌상단 기준 [ymin, xmin, ymax, xmax] 정규화 좌표(0~1000 정수)입니다.
2. 라벨 텍스트가 아니라 **실제로 값/서명/도장/체크를 써넣을 빈칸 내부 영역**만 정확히 감싸세요.
3. 날짜(년/월/일), 이름, 생년월일, 성별 체크박스, 국적, 외국인등록번호, 여권번호, 주소, 연락처(전화번호), 서명/싸인란(customerSignature), 담당 행정사 도장/직인란(assigneeStamp), 금액, 위임/업무 내용 빈칸을 꼼꼼히 찾으세요.
4. 서명란과 인/도장란이 "(서명 또는 인)"처럼 하나로 합쳐져 있는 경우 고객 서명란은 customerSignature, 행정사/수임인/대행자 도장란은 assigneeStamp를 우선 제안하세요.
5. 이미 인쇄되어 있는 고정 문구나 안내문 위에는 배치하지 마세요.
6. ${customRuleText}
7. confidence 기준:
   - "high": 라벨과 빈칸 경계가 명확하고 항목 연결이 확실함
   - "medium": 대체로 맞지만 약간의 위치/항목 조정이 필요할 수 있음
   - "low": 라벨이 모호하거나 빈칸 경계/항목 매핑이 불확실함 (관리자 확인 필수)
8. 빈칸이 전혀 없는 안내 페이지라면 suggestions를 빈 배열 []로 반환하세요.
9. 같은 페이지에 같은 항목(예: 오늘 날짜, 성명)이 여러 번 나오면 각각 제안해도 됩니다.`;

    const responseSchema = {
      type: "object",
      properties: {
        suggestions: {
          type: "array",
          items: {
            type: "object",
            properties: {
              bindingKey: { type: "string" },
              labelKo: { type: "string" },
              fieldType: { type: "string", enum: ["text", "check", "image"] },
              box_2d: {
                type: "array",
                items: { type: "number" },
              },
              confidence: { type: "string", enum: ["high", "medium", "low"] },
              reason: { type: "string" },
            },
            required: ["bindingKey", "labelKo", "fieldType", "box_2d", "confidence"],
          },
        },
      },
      required: ["suggestions"],
    };

    const MAX_RETRIES = 2;
    const RETRY_DELAYS = [1500, 4000];
    let outputText = "";
    let lastErr: any = null;
    let succeeded = false;

    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
      try {
        const interaction = await ai.interactions.create({
          model: "gemini-3.5-flash-lite",
          store: false,
          generation_config: {
            thinking_level: "low",
          },
          input: [
            {
              type: "image",
              mime_type: resolvedMimeType,
              data: cleanBase64,
            },
            {
              type: "text",
              text: prompt,
            },
          ],
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: responseSchema,
          },
        });
        outputText = interaction.output_text || "";
        succeeded = true;
        break;
      } catch (err: any) {
        lastErr = err;
        const status = extractHttpStatus(err);
        const isRetryable = status === 429 || status === 503;
        if (!isRetryable || attempt >= MAX_RETRIES) {
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAYS[attempt] ?? 3000));
      }
    }

    if (!succeeded) {
      const status = extractHttpStatus(lastErr);
      console.error("[AI PDF Auto-Place][Vercel] upstream error:", status, lastErr?.message || lastErr);
      return sendJson(res, status === 429 ? 429 : 502, {
        error:
          status === 429
            ? "AI 요청 한도를 초과했습니다. 잠시 후 다시 시도해주세요."
            : "AI 서식 분석 중 오류가 발생했습니다. 잠시 후 다시 시도해주세요.",
      });
    }

    let parsed: any = null;
    try {
      parsed = JSON.parse(outputText || "{}");
    } catch {
      return sendJson(res, 502, {
        error: "AI 응답 형식을 해석하지 못했습니다. 다시 시도해주세요.",
      });
    }

    const rawSuggestions = Array.isArray(parsed?.suggestions) ? parsed.suggestions : [];
    const validatedSuggestions = rawSuggestions
      .slice(0, 80)
      .map((item: any) => {
        const bindingKey = typeof item?.bindingKey === "string" ? item.bindingKey.trim() : "";
        const isCustomKey =
          canUseCustom && (bindingKey === "custom_input" || bindingKey === "custom_check");
        const allowed = allowedKeyMap.get(bindingKey);
        if (!allowed && !isCustomKey) return null;

        const box = Array.isArray(item?.box_2d) ? item.box_2d : null;
        if (!box || box.length !== 4) return null;
        const ymin = Number(box[0]);
        const xmin = Number(box[1]);
        const ymax = Number(box[2]);
        const xmax = Number(box[3]);
        if (
          !Number.isFinite(ymin) ||
          !Number.isFinite(xmin) ||
          !Number.isFinite(ymax) ||
          !Number.isFinite(xmax)
        ) {
          return null;
        }

        const clampedYmin = Math.max(0, Math.min(998, Math.round(ymin)));
        const clampedXmin = Math.max(0, Math.min(998, Math.round(xmin)));
        const clampedYmax = Math.max(clampedYmin + 2, Math.min(1000, Math.round(ymax)));
        const clampedXmax = Math.max(clampedXmin + 2, Math.min(1000, Math.round(xmax)));

        const rawConfidence = typeof item?.confidence === "string" ? item.confidence : "low";
        const confidence: "high" | "medium" | "low" =
          rawConfidence === "high" || rawConfidence === "medium" ? rawConfidence : "low";

        const fieldType: "text" | "check" | "image" = isCustomKey
          ? bindingKey === "custom_check"
            ? "check"
            : "text"
          : allowed!.type;

        const labelKo =
          typeof item?.labelKo === "string" && item.labelKo.trim().length > 0
            ? item.labelKo.trim().slice(0, 80)
            : allowed?.labelKo || (fieldType === "check" ? "체크 항목" : "직접 입력 항목");

        const reason =
          typeof item?.reason === "string" ? item.reason.trim().slice(0, 120) : undefined;

        return {
          bindingKey,
          labelKo,
          fieldType,
          box_2d: [clampedYmin, clampedXmin, clampedYmax, clampedXmax] as [
            number,
            number,
            number,
            number,
          ],
          confidence,
          ...(reason ? { reason } : {}),
        };
      })
      .filter((x: any): x is NonNullable<typeof x> => x !== null);

    return sendJson(res, 200, {
      status: "ok",
      pageIndex: resolvedPageIndex,
      suggestions: validatedSuggestions,
    });
  } catch (err: any) {
    console.error("[AI PDF Auto-Place][Vercel] Error:", err);
    return sendJson(res, 500, {
      error: "AI 자동 배치 처리 중 오류가 발생했습니다.",
    });
  }
}
