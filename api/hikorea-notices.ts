import type { IncomingMessage, ServerResponse } from "http";
import path from "path";
import fs from "fs";
import axios from "axios";
import * as cheerio from "cheerio";
import { verifyStaffRequest, sendStaffAuthError } from "../server/auth/verifyStaffRequest.ts";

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

const DEFAULT_MANUALS: HiKoreaManual[] = [
  {
    title: "260901 사증.체류 민원 자격별 안내 매뉴얼 수정 이력.hwp",
    link: "https://www.hikorea.go.kr/board/BoardNtcDetailR.pt?BBS_SEQ=1&BBS_GB_CD=BS10&NTCCTT_SEQ=1062&page=1",
  },
  {
    title: "사증민원 자격별 안내 매뉴얼.hwp",
    link: "https://www.hikorea.go.kr/board/BoardNtcDetailR.pt?BBS_SEQ=1&BBS_GB_CD=BS10&NTCCTT_SEQ=1062&page=1",
  },
  {
    title: "체류민원 자격별 안내 매뉴얼.hwp",
    link: "https://www.hikorea.go.kr/board/BoardNtcDetailR.pt?BBS_SEQ=1&BBS_GB_CD=BS10&NTCCTT_SEQ=1062&page=1",
  },
];

const DEFAULT_FALLBACK_NOTICES: HiKoreaNotice[] = [
  {
    isNotice: true,
    title: "하이코리아 공지사항 바로가기 (출입국·외국인정책본부)",
    date: new Date().toISOString().split("T")[0],
    link: "https://www.hikorea.go.kr/board/BoardListR.pt?BBS_SEQ=1&BBS_GB_CD=1",
  },
];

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

  // 2. Scrape live immigration.go.kr press releases
  const targetUrl = `https://www.immigration.go.kr/immigration/1502/subview.do?_=${Date.now()}`;
  let htmlData: string | null = null;

  try {
    const directRes = await axios.get(targetUrl, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        "Accept":
          "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
        "Accept-Language": "ko-KR,ko;q=0.9,en-US;q=0.8,en;q=0.7",
        "Cache-Control": "no-cache",
        "Pragma": "no-cache",
      },
      timeout: 10000,
    });
    if (directRes.status === 200 && typeof directRes.data === "string" && directRes.data.includes("table")) {
      htmlData = directRes.data;
    }
  } catch (err: any) {
    console.warn("[Immigration Press API] Direct fetch failed:", err.message);
  }

  // ScrapingAnt fallback if needed
  if (!htmlData) {
    const apiKey = process.env.SCRAPING_ANT_API_KEY || "c36f76be971e4e698f4f2cdf7f8850d1";
    try {
      const saRes = await axios.get("https://api.scrapingant.com/v2/general", {
        params: {
          url: targetUrl,
          "x-api-key": apiKey,
          proxy_country: "KR",
        },
        timeout: 15000,
      });
      if (saRes.status === 200 && typeof saRes.data === "string" && saRes.data.includes("table")) {
        htmlData = saRes.data;
      }
    } catch (err: any) {
      console.warn("[Immigration Press API] ScrapingAnt fallback failed:", err.message);
    }
  }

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

    // Branch 2: HiKorea Notices (Default)
    // 1. Check Firestore cache first if not forced
    if (!isForce && adminDb) {
      try {
        const cacheSnap = await adminDb.collection("system_cache").doc("hikorea").get();
        if (cacheSnap.exists) {
          const cacheData = cacheSnap.data();
          if (
            cacheData &&
            Array.isArray(cacheData.notices) &&
            cacheData.notices.length > 0
          ) {
            const lastFetch = cacheData.lastFetchTime || cacheData.timestamp || 0;
            const age = Date.now() - lastFetch;
            // If cache is less than 1 hour old, return immediately
            if (age < 1000 * 60 * 60) {
              res.setHeader("Cache-Control", "public, s-maxage=300, stale-while-revalidate=1800");
              res.statusCode = 200;
              res.end(
                JSON.stringify({
                  notices: cacheData.notices,
                  manuals: cacheData.manuals || DEFAULT_MANUALS,
                  lastFetchTime: lastFetch,
                  fromCache: true,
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

    // 2. Scrape live HiKorea notices
    const targetUrl = `https://www.hikorea.go.kr/board/BoardListR.pt?BBS_SEQ=1&BBS_GB_CD=1&_=${Date.now()}`;
    let htmlData: string | null = null;

    // Direct fetch (desktop Korean headers)
    try {
      const directRes = await axios.get(targetUrl, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
          "Accept":
            "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8",
          "Accept-Language": "ko-KR,ko;q=0.9,en-US;q=0.8,en;q=0.7",
          "Cache-Control": "no-cache",
          "Pragma": "no-cache",
        },
        timeout: 10000,
      });
      if (directRes.status === 200 && typeof directRes.data === "string" && directRes.data.includes("table")) {
        htmlData = directRes.data;
      }
    } catch (err: any) {
      console.warn("[HiKorea API] Direct fetch failed:", err.message);
    }

    // ScrapingAnt fallback
    if (!htmlData) {
      const apiKey = process.env.SCRAPING_ANT_API_KEY || "c36f76be971e4e698f4f2cdf7f8850d1";
      try {
        const saRes = await axios.get("https://api.scrapingant.com/v2/general", {
          params: {
            url: targetUrl,
            "x-api-key": apiKey,
            proxy_country: "KR",
          },
          timeout: 15000,
        });
        if (saRes.status === 200 && typeof saRes.data === "string" && saRes.data.includes("table")) {
          htmlData = saRes.data;
        }
      } catch (err: any) {
        console.warn("[HiKorea API] ScrapingAnt fallback failed:", err.message);
      }
    }

    const notices: HiKoreaNotice[] = [];
    if (htmlData) {
      try {
        const $ = cheerio.load(htmlData);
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
      } catch (e: any) {
        console.warn("[HiKorea API] Cheerio parsing failed:", e.message);
      }
    }

    // 3. Fetch Manuals
    let manuals: HiKoreaManual[] = [];
    const manualsUrl =
      "https://www.hikorea.go.kr/board/BoardNtcDetailR.pt?BBS_SEQ=1&BBS_GB_CD=BS10&NTCCTT_SEQ=1062&page=1";
    try {
      const manualsRes = await axios.get(manualsUrl, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
          "Accept":
            "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "ko-KR,ko;q=0.9,en-US;q=0.8,en;q=0.7",
        },
        timeout: 8000,
      });
      if (manualsRes.status === 200 && typeof manualsRes.data === "string") {
        const $m = cheerio.load(manualsRes.data);
        $m("a").each((_, el) => {
          const o = $m(el).attr("onclick") || "";
          const t = $m(el).text().trim();
          if (
            t &&
            (t.includes("pdf") ||
              t.includes("hwp") ||
              t.includes("doc") ||
              o.includes("ownload") ||
              o.includes("file"))
          ) {
            if (!manuals.find((m) => m.title === t)) {
              manuals.push({ title: t, link: manualsUrl });
            }
          }
        });
      }
    } catch (err: any) {
      console.warn("[HiKorea API] Manuals fetch failed:", err.message);
    }

    if (manuals.length === 0) {
      manuals = DEFAULT_MANUALS;
    }

    // 4. If scraping succeeded, save to Firestore and return
    if (notices.length > 0) {
      const fetchTime = Date.now();
      if (adminDb) {
        try {
          await adminDb.collection("system_cache").doc("hikorea").set(
            {
              notices: notices.slice(0, 10),
              manuals,
              lastFetchTime: fetchTime,
              timestamp: fetchTime,
            },
            { merge: true }
          );
        } catch (err: any) {
          console.warn("[HiKorea API] Failed to save cache in Firestore:", err.message);
        }
      }

      res.setHeader("Cache-Control", "public, s-maxage=300, stale-while-revalidate=1800");
      res.statusCode = 200;
      res.end(
        JSON.stringify({
          notices: notices.slice(0, 5),
          manuals,
          lastFetchTime: fetchTime,
        })
      );
      return;
    }

    // 5. If scraping failed, try existing Firestore cache
    if (adminDb) {
      try {
        const fallbackSnap = await adminDb.collection("system_cache").doc("hikorea").get();
        if (fallbackSnap.exists) {
          const fbData = fallbackSnap.data();
          if (fbData && Array.isArray(fbData.notices) && fbData.notices.length > 0) {
            res.statusCode = 200;
            res.end(
              JSON.stringify({
                notices: fbData.notices.slice(0, 5),
                manuals: fbData.manuals || manuals,
                lastFetchTime: fbData.lastFetchTime || Date.now(),
                stale: true,
              })
            );
            return;
          }
        }
      } catch (e: any) {
        console.warn("[HiKorea API] Failed to retrieve fallback cache:", e.message);
      }
    }

    // 6. Last resort fallback (ensures the UI NEVER breaks or returns empty)
    res.statusCode = 200;
    res.end(
      JSON.stringify({
        notices: DEFAULT_FALLBACK_NOTICES,
        manuals,
        lastFetchTime: Date.now(),
        fallback: true,
      })
    );
  } catch (topErr: any) {
    console.error("[HiKorea API] Top-level handler error:", topErr);
    if (!res.headersSent) {
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.statusCode = 200;
      res.end(
        JSON.stringify({
          notices: DEFAULT_FALLBACK_NOTICES,
          manuals: DEFAULT_MANUALS,
          lastFetchTime: Date.now(),
          fallback: true,
          error: topErr?.message || "Internal error",
        })
      );
    }
  }
}
