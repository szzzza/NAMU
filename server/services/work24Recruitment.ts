import axios, { AxiosRequestConfig, AxiosResponse } from "axios";
import * as cheerio from "cheerio";
import qs from "qs";

export interface Work24JobItem {
  company: string;       // 회사명
  title: string;         // 채용제목
  occupation: string;    // 직종
  location: string;      // 지역
  salary: string;        // 급여
  regDate: string;       // 등록일
  closeDate: string;     // 마감일
  wantedAuthNo: string;  // 공고번호
  url: string;           // 원문 URL (반드시 https://www.work24.go.kr...)
}

// 대상 4대 직종 (고용24 대분류 코드)
// 10: 전기·전자·정보통신
// 11: 화학·환경·섬유·의복·식품가공
// 12: 인쇄·목재·공예 및 제조 단순
// 09: 기계·금속·재료
// (농림어업직: 코드 13 - 완전 제외)
export const TARGET_OCCUPATIONS = [
  { code: "10", name: "전기·전자·정보통신" },
  { code: "11", name: "화학·환경·섬유·의복·식품가공" },
  { code: "12", name: "인쇄·목재·공예 및 제조 단순" },
  { code: "09", name: "기계·금속·재료" }
];

export const TARGET_OCC_CODES = TARGET_OCCUPATIONS.map(o => o.code).join("|");

// 고용24(Work24) 공식 지역 코드 매핑 (총 70개 지역, 실측 검증 완료)
export const TARGET_REGIONS: Array<{ province: string; district: string; code: string; work24Name: string }> = [
  // 인천 (2개)
  { province: "인천", district: "강화군", code: "28710", work24Name: "인천 강화군" },
  { province: "인천", district: "옹진군", code: "28720", work24Name: "인천 옹진군" },

  // 경기 (2개)
  { province: "경기", district: "연천군", code: "41800", work24Name: "경기 연천군" },
  { province: "경기", district: "가평군", code: "41820", work24Name: "경기 가평군" },

  // 충북 (6개)
  { province: "충북", district: "제천시", code: "43150", work24Name: "충북 제천시" },
  { province: "충북", district: "보은군", code: "43720", work24Name: "충북 보은군" },
  { province: "충북", district: "옥천군", code: "43730", work24Name: "충북 옥천군" },
  { province: "충북", district: "영동군", code: "43740", work24Name: "충북 영동군" },
  { province: "충북", district: "괴산군", code: "43760", work24Name: "충북 괴산군" },
  { province: "충북", district: "단양군", code: "43800", work24Name: "충북 단양군" },

  // 충남 (9개)
  { province: "충남", district: "공주시", code: "44150", work24Name: "충남 공주시" },
  { province: "충남", district: "보령시", code: "44180", work24Name: "충남 보령시" },
  { province: "충남", district: "논산시", code: "44230", work24Name: "충남 논산시" },
  { province: "충남", district: "금산군", code: "44710", work24Name: "충남 금산군" },
  { province: "충남", district: "부여군", code: "44760", work24Name: "충남 부여군" },
  { province: "충남", district: "서천군", code: "44770", work24Name: "충남 서천군" },
  { province: "충남", district: "청양군", code: "44790", work24Name: "충남 청양군" },
  { province: "충남", district: "예산군", code: "44810", work24Name: "충남 예산군" },
  { province: "충남", district: "태안군", code: "44825", work24Name: "충남 태안군" },

  // 전남 (16개)
  { province: "전남", district: "담양군", code: "46710", work24Name: "전남 담양군" },
  { province: "전남", district: "곡성군", code: "46720", work24Name: "전남 곡성군" },
  { province: "전남", district: "구례군", code: "46730", work24Name: "전남 구례군" },
  { province: "전남", district: "고흥군", code: "46770", work24Name: "전남 고흥군" },
  { province: "전남", district: "보성군", code: "46780", work24Name: "전남 보성군" },
  { province: "전남", district: "화순군", code: "46790", work24Name: "전남 화순군" },
  { province: "전남", district: "장흥군", code: "46800", work24Name: "전남 장흥군" },
  { province: "전남", district: "강진군", code: "46810", work24Name: "전남 강진군" },
  { province: "전남", district: "해남군", code: "46820", work24Name: "전남 해남군" },
  { province: "전남", district: "영암군", code: "46830", work24Name: "전남 영암군" },
  { province: "전남", district: "함평군", code: "46860", work24Name: "전남 함평군" },
  { province: "전남", district: "영광군", code: "46870", work24Name: "전남 영광군" },
  { province: "전남", district: "장성군", code: "46880", work24Name: "전남 장성군" },
  { province: "전남", district: "완도군", code: "46890", work24Name: "전남 완도군" },
  { province: "전남", district: "진도군", code: "46900", work24Name: "전남 진도군" },
  { province: "전남", district: "신안군", code: "46910", work24Name: "전남 신안군" },

  // 전북 (10개)
  { province: "전북", district: "남원시", code: "45190", work24Name: "전북 남원시" },
  { province: "전북", district: "김제시", code: "45210", work24Name: "전북 김제시" },
  { province: "전북", district: "정읍시", code: "45180", work24Name: "전북 정읍시" },
  { province: "전북", district: "진안군", code: "45720", work24Name: "전북 진안군" },
  { province: "전북", district: "무주군", code: "45730", work24Name: "전북 무주군" },
  { province: "전북", district: "장수군", code: "45740", work24Name: "전북 장수군" },
  { province: "전북", district: "임실군", code: "45750", work24Name: "전북 임실군" },
  { province: "전북", district: "순창군", code: "45770", work24Name: "전북 순창군" },
  { province: "전북", district: "고창군", code: "45790", work24Name: "전북 고창군" },
  { province: "전북", district: "부안군", code: "45800", work24Name: "전북 부안군" },

  // 경북 (14개)
  { province: "경북", district: "안동시", code: "47170", work24Name: "경북 안동시" },
  { province: "경북", district: "영주시", code: "47210", work24Name: "경북 영주시" },
  { province: "경북", district: "영천시", code: "47230", work24Name: "경북 영천시" },
  { province: "경북", district: "문경시", code: "47280", work24Name: "경북 문경시" },
  { province: "경북", district: "의성군", code: "47730", work24Name: "경북 의성군" },
  { province: "경북", district: "청송군", code: "47750", work24Name: "경북 청송군" },
  { province: "경북", district: "영양군", code: "47760", work24Name: "경북 영양군" },
  { province: "경북", district: "영덕군", code: "47770", work24Name: "경북 영덕군" },
  { province: "경북", district: "청도군", code: "47820", work24Name: "경북 청도군" },
  { province: "경북", district: "고령군", code: "47830", work24Name: "경북 고령군" },
  { province: "경북", district: "성주군", code: "47840", work24Name: "경북 성주군" },
  { province: "경북", district: "봉화군", code: "47920", work24Name: "경북 봉화군" },
  { province: "경북", district: "울진군", code: "47930", work24Name: "경북 울진군" },
  { province: "경북", district: "울릉군", code: "47940", work24Name: "경북 울릉군" },

  // 경남 (11개)
  { province: "경남", district: "밀양시", code: "48270", work24Name: "경남 밀양시" },
  { province: "경남", district: "의령군", code: "48720", work24Name: "경남 의령군" },
  { province: "경남", district: "함안군", code: "48730", work24Name: "경남 함안군" },
  { province: "경남", district: "창녕군", code: "48740", work24Name: "경남 창녕군" },
  { province: "경남", district: "고성군", code: "48820", work24Name: "경남 고성군" },
  { province: "경남", district: "남해군", code: "48840", work24Name: "경남 남해군" },
  { province: "경남", district: "하동군", code: "48850", work24Name: "경남 하동군" },
  { province: "경남", district: "산청군", code: "48860", work24Name: "경남 산청군" },
  { province: "경남", district: "함양군", code: "48870", work24Name: "경남 함양군" },
  { province: "경남", district: "거창군", code: "48880", work24Name: "경남 거창군" },
  { province: "경남", district: "합천군", code: "48890", work24Name: "경남 합천군" }
];

export const TARGET_REGION_CODES = TARGET_REGIONS.map(r => r.code).join("|");

// 농림어업직 제외 키워드 목록 (수집 후 2중 엄격 필터링용)
export const EXCLUDED_AGRI_KEYWORDS = [
  "농림", "농업", "어업", "축산", "임업", "원예", "작물", "수산", "양식",
  "선원", "농장", "가축", "양돈", "양계", "외항선", "내항선", "어로",
  "선박승선", "목축", "비닐하우스", "과수원", "재배원", "목장", "채소재배",
  "화훼", "수산물가공단순포획", "어선", "어류", "조개", "양어장", "양식장"
];

/**
 * 농림어업직 여부 엄격 판별 (2중 검사)
 */
export function isExcludedAgriJob(item: { title: string; occupation: string; company?: string }): boolean {
  const textToScan = `${item.occupation} ${item.title} ${item.company || ''}`.toLowerCase();
  for (const kw of EXCLUDED_AGRI_KEYWORDS) {
    if (textToScan.includes(kw)) {
      return true;
    }
  }
  return false;
}

/**
 * 지정된 70개 지역 포함 여부 검증 (허용 지역만 수집)
 */
export function isAllowedTargetRegion(location: string): boolean {
  if (!location || typeof location !== 'string' || !location.trim()) {
    return true; // 상세 정보 확인 전이거나 생략된 경우 통과
  }
  const loc = location.replace(/\s+/g, ' ').trim();
  return TARGET_REGIONS.some(r => 
    loc.includes(r.district) || 
    loc.includes(r.work24Name) ||
    (loc.includes(r.province) && loc.includes(r.district.replace(/(시|군|구)$/, '')))
  );
}

/**
 * 원문 링크는 https://www.work24.go.kr 주소만 허용 및 정규화
 */
export function normalizeAndValidateWork24Url(url?: string, wantedAuthNo?: string): string {
  const defaultBase = "https://www.work24.go.kr";
  const authNoClean = (wantedAuthNo || "").trim();

  if (!url || typeof url !== "string" || !url.trim()) {
    return authNoClean 
      ? `${defaultBase}/wk/a/b/1500/empDetailAuthView.do?wantedAuthNo=${encodeURIComponent(authNoClean)}`
      : defaultBase;
  }

  let cleanUrl = url.trim();

  // http:// -> https:// 승격
  if (cleanUrl.startsWith("http://")) {
    cleanUrl = "https://" + cleanUrl.substring(7);
  }

  // 상대 경로 -> https://www.work24.go.kr 붙이기
  if (cleanUrl.startsWith("/")) {
    cleanUrl = `${defaultBase}${cleanUrl}`;
  }

  // https://www.work24.go.kr 도메인만 엄격 허용
  if (!cleanUrl.startsWith("https://www.work24.go.kr")) {
    if (authNoClean) {
      return `${defaultBase}/wk/a/b/1500/empDetailAuthView.do?wantedAuthNo=${encodeURIComponent(authNoClean)}`;
    }
    return defaultBase;
  }

  return cleanUrl;
}

/**
 * 429, 500, 502, 503 오류 발생 시 지수 백오프로 최대 3회 재시도 유틸리티
 */
export async function executeWithRetry<T>(
  requestFn: () => Promise<AxiosResponse<T>>,
  maxRetries: number = 3,
  initialDelayMs: number = 1000
): Promise<AxiosResponse<T>> {
  let lastError: any = null;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await requestFn();
    } catch (err: any) {
      lastError = err;
      const status = err?.response?.status;
      const isRetryableStatus = [429, 500, 502, 503].includes(status);
      const isNetworkError = !err?.response && (
        err.code === 'ECONNABORTED' || 
        err.code === 'ETIMEDOUT' || 
        err.code === 'ECONNRESET' ||
        err.message?.includes('timeout') || 
        err.message?.includes('Network Error')
      );

      if ((isRetryableStatus || isNetworkError) && attempt < maxRetries) {
        const delay = Math.pow(2, attempt) * initialDelayMs + Math.floor(Math.random() * 300);
        console.warn(
          `[Work24 Request] Retryable error (${status || err.code || 'Network Error'}), retrying attempt ${attempt + 1}/${maxRetries} after ${delay}ms...`
        );
        await new Promise(resolve => setTimeout(resolve, delay));
        continue;
      }
      break;
    }
  }

  // HTML 서버 에러 응답을 정제하여 안전한 에러 메시지 생성
  let sanitizedMsg = "고용24 서버와의 통신 중 오류가 발생했습니다.";
  const status = lastError?.response?.status;
  if (status === 429) {
    sanitizedMsg = "고용24 요청 횟수 한도를 초과했습니다. 잠시 후 다시 시도해 주세요.";
  } else if (status === 500 || status === 502 || status === 503) {
    sanitizedMsg = "고용24 서버가 일시적으로 응답하지 않거나 점검 중입니다. 잠시 후 다시 시도해 주세요.";
  } else if (lastError?.message && !lastError.message.includes("<") && !lastError.message.includes("html")) {
    sanitizedMsg = lastError.message;
  }

  const customError = new Error(sanitizedMsg);
  (customError as any).status = status;
  throw customError;
}

/**
 * 공식 WorkNet / Work24 Open API 호출 시도 (API 키가 설정된 경우)
 */
async function fetchViaOfficialApi(apiKey: string, limit: number = 10): Promise<Work24JobItem[] | null> {
  try {
    const apiUrl = "http://openapi.work.go.kr/opi/opi/opia/wantedApi.do";
    const res = await executeWithRetry<string>(() => 
      axios.get(apiUrl, {
        params: {
          authKey: apiKey,
          callTp: "L",
          returnType: "XML",
          startPage: 1,
          display: limit * 3,
          emplymShp: "10", // 상용직
          occupation: TARGET_OCC_CODES,
          region: TARGET_REGION_CODES
        },
        timeout: 8000
      })
    );

    if (res.data && res.data.includes("<wantedRoot>")) {
      const $ = cheerio.load(res.data, { xmlMode: true });
      const items: Work24JobItem[] = [];

      $("wanted").each((_, el) => {
        const company = $(el).find("company").text().trim();
        const title = $(el).find("title").text().trim();
        const wantedAuthNo = $(el).find("wantedAuthNo").text().trim();
        const wantedInfoUrl = $(el).find("wantedInfoUrl").text().trim();
        const salTpNm = $(el).find("salTpNm").text().trim();
        const sal = $(el).find("sal").text().trim();
        const salary = sal ? `${salTpNm} ${sal}`.trim() : salTpNm || "회사내규에 따름";
        const region = $(el).find("region").text().trim();
        const regDt = $(el).find("regDt").text().trim();
        const closeDt = $(el).find("closeDt").text().trim();
        const jobsNm = $(el).find("jobsNm").text().trim() || "제조·생산·기술";

        // 1. 농림어업직 2차 검사
        if (isExcludedAgriJob({ title, occupation: jobsNm, company })) {
          return;
        }

        // 2. 지정 70개 지역 검사
        if (region && !isAllowedTargetRegion(region)) {
          return;
        }

        if (company && title) {
          items.push({
            company,
            title,
            occupation: jobsNm,
            location: region,
            salary,
            regDate: regDt,
            closeDate: closeDt,
            wantedAuthNo,
            url: normalizeAndValidateWork24Url(wantedInfoUrl, wantedAuthNo)
          });
        }
      });

      if (items.length > 0) {
        return items.slice(0, limit);
      }
    }
  } catch (err: any) {
    console.warn("Official Work24 API call failed, falling back to server HTML parser:", err.message);
  }
  return null;
}

/**
 * 고용24 검색결과 페이지를 서버에서 직접 POST 요청 후 파싱
 * (실제 70개 지역코드 및 4대 직종 코드 전송)
 */
async function fetchViaServerHtmlParsing(limit: number = 10): Promise<Work24JobItem[]> {
  const postUrl = "https://www.work24.go.kr/wk/a/b/1200/retriveDtlEmpSrchListInPost.do";

  const formData = {
    currentPageNo: "1",
    pageIndex: "1",
    resultCnt: String(Math.max(limit * 2, 20)),
    sortOrderBy: "DESC",
    sortField: "DATE",
    occupation: TARGET_OCC_CODES,
    occupationParam: TARGET_OCC_CODES,
    region: TARGET_REGION_CODES,
    regionParam: TARGET_REGION_CODES,
    employGbn: "10",
    empTpGbcd: "1",
    siteClcd: "all"
  };

  const res = await executeWithRetry<string>(() =>
    axios.post(postUrl, qs.stringify(formData), {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
        "Referer": "https://www.work24.go.kr/wk/a/b/1200/retriveDtlEmpSrchList.do",
        "Origin": "https://www.work24.go.kr"
      },
      timeout: 15000
    })
  );

  const $ = cheerio.load(res.data);
  const rows = $("#contentArea tbody tr");
  const preliminaryJobs: Work24JobItem[] = [];

  rows.each((_, el) => {
    const company = $(el).find(".cp_name").text().replace(/\s+/g, " ").trim();
    const titleLink = $(el).find("a[data-emp-detail], a[href*='empDetailAuthView']");
    const title = titleLink.text().replace(/\s+/g, " ").trim();
    const href = titleLink.attr("href") || "";

    if (!company || !title) return;

    // 공고번호 파싱
    let wantedAuthNo = "";
    const authMatch = href.match(/wantedAuthNo=([^&]+)/);
    if (authMatch) {
      wantedAuthNo = authMatch[1];
    } else {
      const chkVal = $(el).find("input[id^='chkboxWantedAuthNo']").val();
      if (chkVal && typeof chkVal === "string") {
        wantedAuthNo = chkVal.split("|")[0] || "";
      }
    }

    const fullUrl = normalizeAndValidateWork24Url(href, wantedAuthNo);
    const salary = $(el).find("li.dollar").text().replace(/\s+/g, " ").trim() || "회사내규에 따름";
    const location = $(el).find("li.site").text().replace(/\s+/g, " ").trim();

    const closeDateMatch = $(el).find("p.s1_r:contains('마감일')").text().match(/마감일\s*:\s*([^\s<]+)/);
    const closeDate = closeDateMatch ? closeDateMatch[1] : $(el).find("p.s1_r:contains('마감일')").text().replace(/마감일\s*:\s*/, "").trim();

    const regDateMatch = $(el).find("p.s1_r:contains('등록일')").text().match(/등록일\s*:\s*([^\s<]+)/);
    const regDate = regDateMatch ? regDateMatch[1] : $(el).find("p.s1_r:contains('등록일')").text().replace(/등록일\s*:\s*/, "").trim();

    preliminaryJobs.push({
      company,
      title,
      occupation: "제조·생산·기술", // 상세 페이지 파싱 시 보강
      location,
      salary,
      regDate,
      closeDate,
      wantedAuthNo,
      url: fullUrl
    });
  });

  // 상세 페이지에서 모집 직종 병렬 조회
  await Promise.all(
    preliminaryJobs.map(async (job) => {
      try {
        const detailRes = await executeWithRetry<string>(() => 
          axios.get(job.url, {
            headers: {
              "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
            },
            timeout: 6000
          }),
          2, // 상세 페이지는 최대 2회 재시도
          500
        );
        const $d = cheerio.load(detailRes.data);

        let parsedOcc = "";
        // 1. 테이블 내 '모집 직종' 셀 확인
        $d("tr").each((_, tr) => {
          const th = $d(tr).find("th").text().replace(/\s+/g, " ").trim();
          if (th.includes("모집 직종") || th.includes("모집직종")) {
            const td = $d(tr).find("td").first().text().replace(/\s+/g, " ").trim();
            if (td && !parsedOcc && td !== "-") {
              parsedOcc = td;
            }
          }
        });

        // 2. dt/dd 확인
        if (!parsedOcc) {
          $d("dt").each((_, dt) => {
            const text = $d(dt).text().trim();
            if (text === "모집직종" || text === "모집 직종" || text === "직종") {
              const val = $d(dt).next("dd").text().replace(/\s+/g, " ").trim();
              if (val && !parsedOcc && val !== "-") parsedOcc = val;
            }
          });
        }

        if (parsedOcc) {
          job.occupation = parsedOcc;
        } else {
          // 직종 대분류 키워드 매칭
          const pageText = $d("div.job_desc, .tbl_basic, body").text();
          for (const occ of TARGET_OCCUPATIONS) {
            const parts = occ.name.split("·");
            if (parts.some(p => job.title.includes(p) || pageText.includes(p))) {
              job.occupation = occ.name;
              break;
            }
          }
        }
      } catch (e) {
        // 개별 상세 조회 실패 시 기존 기본값 유지
      }
    })
  );

  // 농림어업직 완전 제외 및 지정 70개 지역 검증 (수집 후 2중 엄격 검증)
  const filtered = preliminaryJobs.filter((j) => {
    // 1. 농림어업직 키워드 제외
    if (isExcludedAgriJob(j)) {
      return false;
    }
    // 2. 지정 70개 지역 외 제외
    if (j.location && !isAllowedTargetRegion(j.location)) {
      return false;
    }
    // 3. 원문 링크가 https://www.work24.go.kr 로 시작하는지 재검증
    if (!j.url.startsWith("https://www.work24.go.kr")) {
      j.url = normalizeAndValidateWork24Url(j.url, j.wantedAuthNo);
    }
    return true;
  });

  return filtered.slice(0, limit);
}

/**
 * 고용24 채용정보 조회 메인 함수
 * 조건:
 * 1. 상용직만 수집 (employGbn=10, empTpGbcd=1)
 * 2. 전기·전자·정보통신, 화학·환경·섬유·의복·식품가공, 인쇄·목재·공예 및 제조 단순, 기계·금속·재료 직종만 포함 (10, 11, 12, 09)
 * 3. 지정 70개 지역(인천2, 경기2, 충북6, 충남9, 전남16, 전북10, 경북14, 경남11) 실제 고용24 지역코드 적용
 * 4. 농림어업직 완전 제외 (수집 전/후 2중 필터링)
 * 5. 공식 API 우선 시도 -> 미설정 시 서버 HTML 파싱
 * 6. 원문 링크는 https://www.work24.go.kr 주소만 허용
 * 7. 429, 500, 502, 503 오류 발생 시 지수 백오프로 최대 3회 재시도
 */
export async function getWork24TestJobs(limit: number = 10): Promise<Work24JobItem[]> {
  const apiKey = process.env.WORK24_API_KEY || process.env.WORKNET_API_KEY || process.env.WORKNET_AUTH_KEY;

  if (apiKey) {
    const apiJobs = await fetchViaOfficialApi(apiKey, limit);
    if (apiJobs && apiJobs.length > 0) {
      return apiJobs;
    }
  }

  return await fetchViaServerHtmlParsing(limit);
}
