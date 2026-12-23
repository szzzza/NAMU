import { auth } from "../firebase";

export class OcrApiAuthError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "OcrApiAuthError";
    this.status = status;
  }
}

export function getOcrAuthErrorMessage(status: number, fallback?: string): string {
  if (status === 401) return "다시 로그인해 주세요";
  if (status === 403) return "사용 권한이 없습니다";
  return fallback || "OCR 서버 요청에 실패했습니다.";
}

/**
 * Returns Authorization header with the current Firebase user's ID token.
 * Throws OcrApiAuthError(401) if the user is not signed in.
 */
export async function getOcrAuthHeaders(
  extraHeaders: Record<string, string> = {}
): Promise<Record<string, string>> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new OcrApiAuthError(401, "다시 로그인해 주세요");
  }
  try {
    const idToken = await currentUser.getIdToken();
    if (!idToken) {
      throw new OcrApiAuthError(401, "다시 로그인해 주세요");
    }
    return {
      ...extraHeaders,
      Authorization: `Bearer ${idToken}`,
    };
  } catch (err) {
    if (err instanceof OcrApiAuthError) throw err;
    throw new OcrApiAuthError(401, "다시 로그인해 주세요");
  }
}

/**
 * Wrapper around fetch for `/api/ocr*` routes that attaches the Firebase ID token
 * and refreshes the token once on 401 before surfacing the localized auth error.
 */
export async function fetchOcrApi(
  url: string,
  init: RequestInit = {}
): Promise<Response> {
  const baseHeaders: Record<string, string> = {};
  if (init.headers) {
    if (init.headers instanceof Headers) {
      init.headers.forEach((v, k) => {
        baseHeaders[k] = v;
      });
    } else if (Array.isArray(init.headers)) {
      for (const [k, v] of init.headers) {
        baseHeaders[k] = v;
      }
    } else {
      Object.assign(baseHeaders, init.headers);
    }
  }

  const headers = await getOcrAuthHeaders(baseHeaders);
  let res = await fetch(url, { ...init, headers });

  // If token just expired, try one forced refresh
  if (res.status === 401 && auth.currentUser) {
    try {
      const freshToken = await auth.currentUser.getIdToken(true);
      if (freshToken) {
        res = await fetch(url, {
          ...init,
          headers: {
            ...baseHeaders,
            Authorization: `Bearer ${freshToken}`,
          },
        });
      }
    } catch {
      // Keep original 401 response
    }
  }

  return res;
}
