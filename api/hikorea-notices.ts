import type { IncomingMessage, ServerResponse } from "http";
import path from "path";
import fs from "fs";
import axios from "axios";
import * as cheerio from "cheerio";
import { verifyStaffRequest, sendStaffAuthError } from "../server/auth/verifyStaffRequest.js";

let cachedAdminApp: any = null;
let cachedAdminDb: any = null;

function isGcpMetadataEnvironment(): boolean {
  return !!(
    process.env.K_SERVICE ||
    process.env.FUNCTION_TARGET ||
    process.env.GAE_SERVICE ||
    process.env.CLOUD_RUN_JOB ||
    process.env.GOOGLE_CLOUD_PROJECT
  );
}

function isVercelOrExternalProduction(): boolean {
  if (process.env.VERCEL === "1" || process.env.VERCEL_ENV || process.env.NOW_REGION) {
    return true;
  }
  if (process.env.NODE_ENV === "production" && !isGcpMetadataEnvironment()) {
    return true;
  }
  return false;
}

function parseServiceAccount(raw: string): any {
  let text = raw.trim();
  if (!text.startsWith("{") && text.length > 50) {
    try {
      const decoded = Buffer.from(text, "base64").toString("utf8");
      if (decoded.trim().startsWith("{")) {
        text = decoded.trim();
      }
    } catch {}
  }
  const sa = JSON.parse(text);
  if (sa.private_key && typeof sa.private_key === "string") {
    sa.private_key = sa.private_key.replace(/\\n/g, "\n");
  }
  return sa;
}

async function getLocalAdminApp(): Promise<any> {
  if (cachedAdminApp) return cachedAdminApp;

  const adminApp = await import("firebase-admin/app");
  if (adminApp.getApps().length > 0) {
    cachedAdminApp = adminApp.getApps()[0];
    return cachedAdminApp;
  }

  let config: any = {};
  const configPath = path.join(process.cwd(), "firebase-applet-config.json");
  if (fs.existsSync(configPath)) {
    try {
      config = JSON.parse(fs.readFileSync(configPath, "utf8"));
    } catch {}
  }

  const saKeyEnv =
    process.env.FIREBASE_SERVICE_ACCOUNT_KEY ||
    process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON;
  const saPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  const localSaPath = path.join(process.cwd(), "service-account.json");
  const backendProjectId = process.env.FIREBASE_PROJECT_ID || config?.projectId;

  let serviceAccount: any = null;

  if (saKeyEnv) {
    try {
      serviceAccount = parseServiceAccount(saKeyEnv);
    } catch (err: any) {
      console.warn("[HiKorea API] Failed to parse FIREBASE_SERVICE_ACCOUNT_KEY:", err?.message || err);
      return null;
    }
  } else if (saPath && fs.existsSync(saPath)) {
    try {
      serviceAccount = parseServiceAccount(fs.readFileSync(saPath, "utf8"));
    } catch (err: any) {
      console.warn("[HiKorea API] Failed to read GOOGLE_APPLICATION_CREDENTIALS:", err?.message || err);
      return null;
    }
  } else if (fs.existsSync(localSaPath)) {
    try {
      serviceAccount = parseServiceAccount(fs.readFileSync(localSaPath, "utf8"));
    } catch (err: any) {
      console.warn("[HiKorea API] Failed to read service-account.json:", err?.message || err);
      return null;
    }
  }

  if (serviceAccount) {
    try {
      cachedAdminApp = adminApp.initializeApp({
        credential: adminApp.cert(serviceAccount),
        projectId: backendProjectId || serviceAccount.project_id,
        storageBucket: config?.storageBucket,
      });
      return cachedAdminApp;
    } catch (initErr: any) {
      console.warn("[HiKorea API] Firebase Admin cert init warning:", initErr?.message || initErr);
      return null;
    }
  }

  if (isVercelOrExternalProduction()) {
    console.warn("[HiKorea API] FIREBASE_SERVICE_ACCOUNT_KEY is not configured on Vercel. In-memory cache will be used.");
    return null;
  }

  try {
    if (backendProjectId) {
      cachedAdminApp = adminApp.initializeApp({
        projectId: backendProjectId,
        storageBucket: config?.storageBucket,
      });
    } else {
      cachedAdminApp = adminApp.initializeApp();
    }
    return cachedAdminApp;
  } catch (adcErr: any) {
    console.warn("[HiKorea API] Firebase Admin ADC init warning:", adcErr?.message || adcErr);
    return null;
  }
}

async function getLocalAdminDb(): Promise<any> {
  if (cachedAdminDb) return cachedAdminDb;

  try {
    const app = await getLocalAdminApp();
    if (!app) return null;

    const adminFirestore = await import("firebase-admin/firestore");

    let config: any = {};
    const configPath = path.join(process.cwd(), "firebase-applet-config.json");
    if (fs.existsSync(configPath)) {
      try {
        config = JSON.parse(fs.readFileSync(configPath, "utf8"));
      } catch {}
    }

    const backendDbId = process.env.FIREBASE_DATABASE_ID || config?.firestoreDatabaseId;
    if (backendDbId) {
      cachedAdminDb = adminFirestore.getFirestore(app, backendDbId);
    } else {
      cachedAdminDb = adminFirestore.getFirestore(app);
    }
    return cachedAdminDb;
  } catch (err) {
    console.warn("[HiKorea API] Firebase Admin DB init warning:", err);
    return null;
  }
}

interface HiKoreaNotice {
  isNotice: boolean;
  title: string;
  date: string;
  link: string;
}

interface HiKoreaManual {
  title: string;
  link: string;
}

const HIKOREA_MANUALS_URL =
  "https://www.hikorea.go.kr/board/BoardNtcDetailR.pt?BBS_SEQ=1&BBS_GB_CD=BS10&NTCCTT_SEQ=1062&page=1";
const HIKOREA_NOTICES_LIST_URL =
  "https://www.hikorea.go.kr/board/BoardListR.pt?BBS_SEQ=1&BBS_GB_CD=1";
const IMMIGRATION_PRESS_URL =
  "https://www.immigration.go.kr/immigration/1502/subview.do";

const BROWSER_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
  Accept:
    "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8",
  "Accept-Language": "ko-KR,ko;q=0.9,en-US;q=0.8,en;q=0.7",
  "Cache-Control": "no-cache",
  Pragma: "no-cache",
};

async function fetchViaScrapingAnt(
  url: string,
  options: {
    timeoutMs?: number;
    validate?: (html: string) => boolean;
    label: string;
  }
): Promise<{ html: string | null; error: string | null }> {
  const apiKey = (process.env.SCRAPING_ANT_API_KEY || "").trim();
  if (!apiKey) {
    return {
      html: null,
      error: "SCRAPING_ANT_API_KEY 환경 변수가 설정되지 않았습니다.",
    };
  }

  const timeoutMs = options.timeoutMs ?? 45000;
  try {
    const response = await axios.get("https://api.scrapingant.com/v2/general", {
      params: {
        url,
        "x-api-key": apiKey,
        proxy_country: "KR",
      },
      timeout: timeoutMs,
      responseType: "text",
      validateStatus: () => true,
    });

    if (response.status !== 200) {
      let detail = `HTTP ${response.status}`;
      if (response.status === 401 || response.status === 403) {
        detail = `API 키 인증 실패 (HTTP ${response.status})`;
      } else if (response.status === 402 || response.status === 429) {
        detail = `호출 한도 초과 또는 요청 제한 (HTTP ${response.status})`;
      }
      console.warn(`[${options.label}] ScrapingAnt returned ${response.status}`);
      return { html: null, error: detail };
    }

    const html = typeof response.data === "string" ? response.data : "";
    if (!html) {
      return { html: null, error: "빈 응답을 받았습니다." };
    }

    if (options.validate && !options.validate(html)) {
      console.warn(`[${options.label}] ScrapingAnt returned unexpected HTML`);
      return { html: null, error: "예상한 페이지 내용을 찾지 못했습니다." };
    }

    return { html, error: null };
  } catch (err: any) {
    const isTimeout =
      err?.code === "ECONNABORTED" || /timeout/i.test(String(err?.message || ""));
    const reason = isTimeout
      ? "응답 시간 초과"
      : err?.message || "네트워크 오류";
    console.warn(`[${options.label}] ScrapingAnt failed:`, reason);
    return { html: null, error: reason };
  }
}

async function fetchHtmlWithRetry(
  url: string,
  options: {
    timeoutMs?: number;
    referer?: string;
    validate?: (html: string) => boolean;
    label: string;
  }
): Promise<string | null> {
  const timeoutMs = options.timeoutMs ?? 12000;
  const headers: Record<string, string> = { ...BROWSER_HEADERS };
  if (options.referer) {
    headers.Referer = options.referer;
  }

  // Attempt 1 (initial) + Attempt 2 (1 retry on failure)
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const response = await axios.get(url, {
        headers,
        timeout: timeoutMs,
        responseType: "text",
      });
      if (response.status === 200 && typeof response.data === "string") {
        const html = response.data;
        if (!options.validate || options.validate(html)) {
          return html;
        }
        console.warn(`[${options.label}] Attempt ${attempt} returned unexpected HTML`);
      } else {
        console.warn(`[${options.label}] Attempt ${attempt} returned status ${response.status}`);
      }
    } catch (err: any) {
      console.warn(
        `[${options.label}] Attempt ${attempt} failed:`,
        err?.message || err
      );
    }
    if (attempt < 2) {
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
  }
  return null;
}

const FILE_EXT_REGEX = /\.(hwpx?|pdf|docx?|xlsx?|pptx?|zip|csv|txt)(\b|$)/i;
const IGNORED_ATTACHMENT_LABELS = new Set([
  "다운로드",
  "미리보기",
  "바로보기",
  "보기",
  "닫기",
  "목록",
  "이전",
  "다음",
  "저장",
  "인쇄",
]);

function cleanAttachmentFilename(el: any, $: cheerio.CheerioAPI): string {
  const clone = $(el).clone();
  clone.find(".sound_only, .sr-only, .blind, .hidden, img, svg").remove();
  return clone.text().replace(/\s+/g, " ").trim();
}

function isLikelyAttachmentLink(
  title: string,
  onclick: string,
  href: string
): boolean {
  if (!title || title.length < 3) return false;
  if (IGNORED_ATTACHMENT_LABELS.has(title)) return false;
  if (/^[\d.,]+\s*(?:bytes?|kb|mb|gb)$/i.test(title)) return false;

  const hasFileExt = FILE_EXT_REGEX.test(title);
  const meta = `${onclick} ${href}`;
  const isDownloadAction =
    /(?:filedown|download|fn_file|atchfile|board_file|file_down|fileview|fn_down)/i.test(
      meta
    );

  return hasFileExt || isDownloadAction;
}

function parseHikoreaManualsFromHtml(html: string, manualsUrl: string): HiKoreaManual[] {
  const $ = cheerio.load(html);
  const manuals: HiKoreaManual[] = [];
  const seen = new Set<string>();

  const pushManual = (title: string) => {
    const cleaned = title.replace(/\s+/g, " ").trim();
    if (!cleaned || seen.has(cleaned)) return;
    seen.add(cleaned);
    manuals.push({ title: cleaned, link: manualsUrl });
  };

  // Priority 1: Read strictly from attachment section(s) on the detail page
  const attachmentContainers: any[] = [];
  $("th, dt").each((_, el) => {
    const label = $(el).text().replace(/\s+/g, " ").trim();
    if (/첨부/.test(label)) {
      const next = $(el).next("td, dd");
      if (next.length > 0) {
        attachmentContainers.push(next);
      }
    }
  });

  if (attachmentContainers.length === 0) {
    $(
      ".file_area, .board_file, .atch_file, .attach_file, .attach, .fileList, .file_list, .bbs_file, [class*='file_list'], [class*='atch']"
    ).each((_, el) => {
      attachmentContainers.push($(el));
    });
  }

  for (const container of attachmentContainers) {
    container.find("a").each((_: number, el: any) => {
      const title = cleanAttachmentFilename(el, $);
      const onclick = $(el).attr("onclick") || "";
      const href = $(el).attr("href") || "";
      if (isLikelyAttachmentLink(title, onclick, href)) {
        pushManual(title);
      }
    });
  }

  // Priority 2: If no structured attachment section was matched, scan all download/file links
  if (manuals.length === 0) {
    $("a").each((_, el) => {
      const title = cleanAttachmentFilename(el, $);
      const onclick = $(el).attr("onclick") || "";
      const href = $(el).attr("href") || "";
      if (isLikelyAttachmentLink(title, onclick, href)) {
        pushManual(title);
      }
    });
  }

  return manuals;
}

const HIKOREA_CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour

interface ImmigrationPressItem {
  id: string;
  title: string;
  department: string;
  date: string;
  detailUrl: string;
}

const DEFAULT_FALLBACK_PRESS_RELEASES: ImmigrationPressItem[] = [
  {
    id: "1",
    title: "출입국·외국인정책본부 보도자료 바로가기",
    department: "출입국·외국인정책본부",
    date: new Date().toISOString().split("T")[0].replace(/-/g, "."),
    detailUrl: "https://www.immigration.go.kr/immigration/1502/subview.do",
  },
];

async function handleImmigrationPress(
  req: IncomingMessage,
  res: ServerResponse,
  adminDb: any,
  isForce: boolean
) {
  const cacheTtlMs = 60 * 60 * 1000; // 1 hour TTL

  // 1. Check Firestore cache first if not forced
  if (!isForce && adminDb) {
    try {
      const cacheSnap = await adminDb.collection("system_cache").doc("immigration_press").get();
      if (cacheSnap.exists) {
        const cacheData = cacheSnap.data();
        if (cacheData && Array.isArray(cacheData.items) && cacheData.items.length > 0) {
          const lastFetch = cacheData.fetchedAt || cacheData.lastFetchTime || 0;
          const age = Date.now() - lastFetch;
          if (age < cacheTtlMs) {
            res.setHeader("Cache-Control", "public, s-maxage=300, stale-while-revalidate=1800");
            res.statusCode = 200;
            res.end(
              JSON.stringify({
                items: cacheData.items.slice(0, 5),
                lastFetchTime: lastFetch,
                sourceUrl: cacheData.sourceUrl || "https://www.immigration.go.kr/immigration/1502/subview.do",
                fromCache: true,
              })
            );
            return;
          }
        }
      }
    } catch (e: any) {
      console.warn("[Immigration Press API] Error reading Firestore cache:", e.message);
    }
  }

  // 2. Scrape live immigration.go.kr press releases directly (1 retry on failure)
  const targetUrl = `${IMMIGRATION_PRESS_URL}?_=${Date.now()}`;
  const htmlData = await fetchHtmlWithRetry(targetUrl, {
    timeoutMs: 12000,
    validate: (html) => html.includes("table"),
    label: "Immigration Press API",
  });

  const items: ImmigrationPressItem[] = [];
  if (htmlData) {
    try {
      const $ = cheerio.load(htmlData);
      $("table tbody tr").each((_, el) => {
        if (items.length >= 10) return;
        const row = $(el);
        const cells = row.find("td");
        if (cells.length < 3) return;

        const idText = $(cells[0]).text().trim();
        const linkEl = $(cells[1]).find("a");
        if (!linkEl.length) return;

        let href = linkEl.attr("href") || "";
        if (href && !href.startsWith("http")) {
          href = "https://www.immigration.go.kr" + (href.startsWith("/") ? "" : "/") + href;
        }

        linkEl.find("span.sound_only, span.sr-only, .sound_only, .sr-only").remove();
        let title = linkEl.text().trim();
        title = title.replace(/새글작성|NEW|첨부파일|파일/gi, "").replace(/\s+/g, " ").trim();

        const department = cells.length >= 4 ? $(cells[3]).text().trim() : "출입국·외국인정책본부";

        let date = cells.length >= 6 ? $(cells[5]).text().trim() : "";
        if (!/^\d{4}[\.-]\d{2}[\.-]\d{2}$/.test(date)) {
          cells.each((_, cel) => {
            const txt = $(cel).text().trim();
            if (/^\d{4}[\.-]\d{2}[\.-]\d{2}$/.test(txt)) {
              date = txt.replace(/-/g, ".");
            }
          });
        } else {
          date = date.replace(/-/g, ".");
        }

        if (title && href && !title.includes("등록된 게시물이 없습니다")) {
          items.push({
            id: idText || String(items.length + 1),
            title,
            department: department || "출입국·외국인정책본부",
            date: date || new Date().toISOString().split("T")[0].replace(/-/g, "."),
            detailUrl: href,
          });
        }
      });
    } catch (e: any) {
      console.warn("[Immigration Press API] Cheerio parsing failed:", e.message);
    }
  }

  // 3. Save to cache if succeeded
  if (items.length > 0) {
    const fetchTime = Date.now();
    if (adminDb) {
      try {
        await adminDb.collection("system_cache").doc("immigration_press").set(
          {
            items: items.slice(0, 10),
            fetchedAt: fetchTime,
            lastFetchTime: fetchTime,
            sourceUrl: "https://www.immigration.go.kr/immigration/1502/subview.do",
          },
          { merge: true }
        );
      } catch (err: any) {
        console.warn("[Immigration Press API] Failed to save cache in Firestore:", err.message);
      }
    }

    res.setHeader("Cache-Control", "public, s-maxage=300, stale-while-revalidate=1800");
    res.statusCode = 200;
    res.end(
      JSON.stringify({
        items: items.slice(0, 5),
        lastFetchTime: fetchTime,
        sourceUrl: "https://www.immigration.go.kr/immigration/1502/subview.do",
      })
    );
    return;
  }

  // 4. If scraping failed, try stale cache
  if (adminDb) {
    try {
      const fallbackSnap = await adminDb.collection("system_cache").doc("immigration_press").get();
      if (fallbackSnap.exists) {
        const fbData = fallbackSnap.data();
        if (fbData && Array.isArray(fbData.items) && fbData.items.length > 0) {
          res.statusCode = 200;
          res.end(
            JSON.stringify({
              items: fbData.items.slice(0, 5),
              lastFetchTime: fbData.fetchedAt || fbData.lastFetchTime || Date.now(),
              sourceUrl: "https://www.immigration.go.kr/immigration/1502/subview.do",
              stale: true,
            })
          );
          return;
        }
      }
    } catch (e: any) {
      console.warn("[Immigration Press API] Failed to retrieve fallback cache:", e.message);
    }
  }

  // 5. Default fallback
  res.statusCode = 200;
  res.end(
    JSON.stringify({
      items: DEFAULT_FALLBACK_PRESS_RELEASES,
      lastFetchTime: Date.now(),
      sourceUrl: "https://www.immigration.go.kr/immigration/1502/subview.do",
      fallback: true,
    })
  );
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    // CORS & Security Headers
    const origin = (req.headers.origin as string) || "";
    const appOrigin = (process.env.APP_URL || "https://mp-namu.vercel.app").trim().replace(/\/+$/, "");
    const allowedOrigins = [
      appOrigin,
      "https://mp-namu.vercel.app",
      "http://localhost:3000",
      "http://localhost:5173",
      "http://127.0.0.1:3000",
      "http://127.0.0.1:5173",
    ];
    if (origin && allowedOrigins.includes(origin)) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Access-Control-Allow-Credentials", "true");
    }
    res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization");
    res.setHeader("Content-Type", "application/json; charset=utf-8");

    if (req.method === "OPTIONS") {
      res.statusCode = 204;
      res.end();
      return;
    }

    const authResult = await verifyStaffRequest(req);
    if (!authResult.ok) {
      sendStaffAuthError(res, authResult);
      return;
    }

    const rawUrl = (req as any).originalUrl || req.url || "";
    const urlObj = new URL(rawUrl, "http://localhost");
    const queryParams = (req as any).query || {};
    const isForce =
      rawUrl.includes("force=true") ||
      urlObj.searchParams.get("force") === "true" ||
      queryParams.force === "true" ||
      queryParams.force === true;

    const rawSource =
      queryParams.source ||
      queryParams.action ||
      urlObj.searchParams.get("source") ||
      urlObj.searchParams.get("action") ||
      "hikorea";
    const source = String(rawSource).toLowerCase();

    let adminDb: any = null;
    try {
      adminDb = await getLocalAdminDb();
    } catch (err: any) {
      console.warn("[HiKorea API] Firebase Admin DB not available, proceeding with direct fetch:", err.message);
    }

    // Branch 1: Immigration Press Releases
    if (source === "immigrationpress" || source === "press" || source === "immigration_press") {
      await handleImmigrationPress(req, res, adminDb, isForce);
      return;
    }

    // Branch 2: HiKorea Notices & Manuals (via ScrapingAnt KR proxy, 1-hour cache)
    let cachedNotices: HiKoreaNotice[] = [];
    let cachedManuals: HiKoreaManual[] = [];
    let cachedLastFetchTime: number | null = null;
    let cachedLastCheckedAt: number | null = null;
    let cachedLastError: string | null = null;
    let cachedNoticesError: string | null = null;
    let cachedManualsError: string | null = null;

    if (adminDb) {
      try {
        const cacheSnap = await adminDb.collection("system_cache").doc("hikorea").get();
        if (cacheSnap.exists) {
          const cacheData = cacheSnap.data();
          if (cacheData) {
            if (Array.isArray(cacheData.notices) && cacheData.notices.length > 0) {
              cachedNotices = cacheData.notices;
            }
            if (Array.isArray(cacheData.manuals) && cacheData.manuals.length > 0) {
              cachedManuals = cacheData.manuals;
            }
            if (typeof cacheData.lastFetchTime === "number") {
              cachedLastFetchTime = cacheData.lastFetchTime;
            } else if (typeof cacheData.timestamp === "number") {
              cachedLastFetchTime = cacheData.timestamp;
            }
            if (typeof cacheData.lastCheckedAt === "number") {
              cachedLastCheckedAt = cacheData.lastCheckedAt;
            } else if (cachedLastFetchTime !== null) {
              cachedLastCheckedAt = cachedLastFetchTime;
            }
            if (typeof cacheData.lastError === "string" && cacheData.lastError.trim()) {
              cachedLastError = cacheData.lastError.trim();
            }
            if (typeof cacheData.noticesError === "string" && cacheData.noticesError.trim()) {
              cachedNoticesError = cacheData.noticesError.trim();
            }
            if (typeof cacheData.manualsError === "string" && cacheData.manualsError.trim()) {
              cachedManualsError = cacheData.manualsError.trim();
            }

            // Keep 1-hour cache to save ScrapingAnt calls (both success & failure cached for 1h unless forced)
            const hasCacheEntry = cachedNotices.length > 0 || cachedManuals.length > 0 || cachedLastCheckedAt !== null;
            if (
              !isForce &&
              hasCacheEntry &&
              cachedLastCheckedAt !== null &&
              Date.now() - cachedLastCheckedAt < HIKOREA_CACHE_TTL_MS
            ) {
              res.setHeader("Cache-Control", "public, s-maxage=300, stale-while-revalidate=1800");
              res.statusCode = 200;
              res.end(
                JSON.stringify({
                  notices: cachedNotices.slice(0, 5),
                  manuals: cachedManuals,
                  noticesUpdated: false,
                  manualsUpdated: false,
                  lastFetchTime: cachedLastFetchTime,
                  lastCheckedAt: cachedLastCheckedAt,
                  lastError: cachedLastError,
                  noticesError: cachedNoticesError,
                  manualsError: cachedManualsError,
                  fromCache: true,
                  stale: Boolean(cachedLastError),
                })
              );
              return;
            }
          }
        }
      } catch (e: any) {
        console.warn("[HiKorea API] Error reading Firestore cache:", e.message);
      }
    }

    const checkedAt = Date.now();

    // 1. Scrape HiKorea notices via ScrapingAnt KR proxy
    const noticesTargetUrl = `${HIKOREA_NOTICES_LIST_URL}&_=${checkedAt}`;
    const noticesRes = await fetchViaScrapingAnt(noticesTargetUrl, {
      timeoutMs: 45000,
      validate: (html) => html.includes("table"),
      label: "HiKorea Notices API",
    });

    const notices: HiKoreaNotice[] = [];
    let noticesError: string | null = noticesRes.error;
    if (noticesRes.html) {
      try {
        const $ = cheerio.load(noticesRes.html);
        $("table tbody tr").each((_, el) => {
          const isNoticeCell = $(el).find("td").eq(0).text().trim();
          const isNotice =
            isNoticeCell === "Notice" || isNoticeCell === "공지" || isNoticeCell === "";
          const title = $(el).find("a").text().trim().replace(/\s+/g, " ");
          const date =
            $(el).find("td").eq(4).text().trim() ||
            $(el).find("td:last-child").text().trim();
          let link = $(el).find("a").attr("onclick") || "";
          if (link && link.includes("'")) {
            const matches = link.match(/'([^']+)'/g);
            if (matches && matches.length >= 1) {
              const seq = matches[matches.length - 1].replace(/'/g, "");
              link = `https://www.hikorea.go.kr/board/BoardNtcDetailR.pt?BBS_SEQ_GB_CD=&BBS_SEQ=1&BBS_GB_CD=BS10&NTCCTT_SEQ=${seq}&page=1`;
            }
          } else {
            link = $(el).find("a").attr("href") || "";
            if (link && !link.includes("http")) {
              link = `https://www.hikorea.go.kr${link}`;
            }
          }
          if (title && !title.includes("등록된") && title.length > 2) {
            notices.push({ isNotice, title, date, link });
          }
        });
        if (notices.length === 0) {
          noticesError = "공지사항 목록이 비어 있습니다.";
        }
      } catch (e: any) {
        console.warn("[HiKorea Notices API] Cheerio parsing failed:", e.message);
        noticesError = "공지사항 페이지 분석 실패";
      }
    }

    // 2. Scrape HiKorea manuals detail page via ScrapingAnt KR proxy (sequential to avoid concurrency limit)
    const manualsRes = await fetchViaScrapingAnt(HIKOREA_MANUALS_URL, {
      timeoutMs: 45000,
      validate: (html) => html.length > 500,
      label: "HiKorea Manuals API",
    });

    const manuals: HiKoreaManual[] = [];
    let manualsError: string | null = manualsRes.error;
    if (manualsRes.html) {
      try {
        const parsedManuals = parseHikoreaManualsFromHtml(
          manualsRes.html,
          HIKOREA_MANUALS_URL
        );
        if (parsedManuals.length > 0) {
          manuals.push(...parsedManuals);
        } else {
          manualsError = "매뉴얼 상세 페이지에서 첨부파일을 찾지 못했습니다.";
        }
      } catch (err: any) {
        console.warn("[HiKorea Manuals API] Cheerio parsing failed:", err.message);
        manualsError = "매뉴얼 상세 페이지 분석 실패";
      }
    }

    const noticesUpdated = notices.length > 0;
    const manualsUpdated = manuals.length > 0;

    const finalNotices = noticesUpdated ? notices.slice(0, 10) : cachedNotices;
    const finalManuals = manualsUpdated ? manuals : cachedManuals;

    const errorParts: string[] = [];
    if (!noticesUpdated && noticesError) {
      errorParts.push(`공지사항: ${noticesError}`);
    }
    if (!manualsUpdated && manualsError) {
      errorParts.push(`매뉴얼: ${manualsError}`);
    }
    const lastError = errorParts.length > 0 ? errorParts.join(" / ") : null;

    const nextLastFetchTime =
      noticesUpdated && manualsUpdated
        ? checkedAt
        : noticesUpdated && cachedLastFetchTime === null
          ? checkedAt
          : cachedLastFetchTime;

    if (adminDb) {
      try {
        const cachePayload: Record<string, any> = {
          lastCheckedAt: checkedAt,
          lastError,
          noticesError: noticesUpdated ? null : noticesError,
          manualsError: manualsUpdated ? null : manualsError,
          timestamp: checkedAt,
        };
        if (noticesUpdated) {
          cachePayload.notices = finalNotices;
        }
        if (manualsUpdated) {
          cachePayload.manuals = finalManuals;
        }
        if (nextLastFetchTime !== null) {
          cachePayload.lastFetchTime = nextLastFetchTime;
        }
        await adminDb.collection("system_cache").doc("hikorea").set(cachePayload, { merge: true });
      } catch (err: any) {
        console.warn("[HiKorea API] Failed to save cache in Firestore:", err.message);
      }
    }

    res.setHeader(
      "Cache-Control",
      lastError ? "no-store" : "public, s-maxage=300, stale-while-revalidate=1800"
    );
    res.statusCode = 200;
    res.end(
      JSON.stringify({
        notices: finalNotices.slice(0, 5),
        manuals: finalManuals,
        noticesUpdated,
        manualsUpdated,
        lastFetchTime: nextLastFetchTime,
        lastCheckedAt: checkedAt,
        lastError,
        noticesError: noticesUpdated ? null : noticesError,
        manualsError: manualsUpdated ? null : manualsError,
        stale: Boolean(lastError),
      })
    );
    return;
  } catch (topErr: any) {
    console.error("[HiKorea API] Top-level handler error:", topErr);
    if (!res.headersSent) {
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.statusCode = 200;
      res.end(
        JSON.stringify({
          notices: [],
          manuals: [],
          noticesUpdated: false,
          manualsUpdated: false,
          lastFetchTime: null,
          lastCheckedAt: Date.now(),
          lastError: topErr?.message || "알 수 없는 오류",
          stale: true,
        })
      );
    }
  }
}
