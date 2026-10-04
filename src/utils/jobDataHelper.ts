import rawVisaJobs from '../../jobs_visa.json';
import rawJobs from '../../jobs.json';
import { Work24Job } from '../types';

export interface StandardJob {
  id: string;
  company: string;
  title: string;
  occupation: string;
  location: string;
  salary: string;
  regDate: string;
  closeDate: string;
  wantedAuthNo: string;
  url: string;
  link: string;
  source: string;
  tags: string[];
  imageUrl?: string;
  content?: string;
}

// Helper to extract location, salary, occupation, closeDate from tags & title
export function parseRawJobItem(item: any, index: number): StandardJob {
  const company = (item.company || item.companyName || '구인기업').trim();
  const title = (item.title || item.jobTitle || '채용공고').trim();
  const tags: string[] = Array.isArray(item.tags) ? item.tags : [];
  
  // 1. Location
  let location = item.location || item.address || '';
  if (!location) {
    const locTag = tags.find(t => 
      t.includes('시') || t.includes('도') || t.includes('군') || t.includes('구') ||
      t.includes('서울') || t.includes('경기') || t.includes('인천') || t.includes('충남') ||
      t.includes('충북') || t.includes('대전') || t.includes('경북') || t.includes('경남') ||
      t.includes('대구') || t.includes('부산') || t.includes('울산') || t.includes('전북') ||
      t.includes('전남') || t.includes('광주') || t.includes('강원') || t.includes('제주') || t.includes('세종')
    );
    if (locTag) {
      location = locTag;
    } else {
      // Check title for locations
      const locMatch = title.match(/\[(청주|서울|경기|인천|부산|대구|광주|대전|울산|세종|강원|충북|충남|전북|전남|경북|경남|제주|화성|평택|안산|시흥|김포|파주|포천|양주|이천|안성|오산|여주|용인|성남|수원|부천|고양|남양주|천안|아산|서산|당진|논산|공주|보령|예산|태안|홍성|부여|서천|청양|금산|청주|충주|제천|음성|진천|옥천|영동|증평|괴산|단양|보은|전주|익산|군산|정읍|남원|김제|완주|고창|부안|순창|임실|장수|진안|무주|목포|여수|순천|나주|광양|담양|곡성|구례|고흥|보성|화순|장흥|강진|해남|영암|무안|함평|영광|장성|완도|진도|신안|포항|경주|김천|안동|구미|영주|영천|상주|문경|경산|군위|의성|청송|영양|영덕|청도|고령|성주|칠곡|예천|봉화|울진|울릉|창원|진주|통영|사천|김해|밀양|거제|양산|의령|함안|창녕|고성|남해|하동|산청|함양|거창|합천)\]/);
      if (locMatch) {
        location = locMatch[1];
      } else {
        location = '전국/근무지 협의';
      }
    }
  }

  // 2. Salary
  let salary = item.salary || '';
  if (!salary) {
    const salaryTag = tags.find(t => 
      t.includes('월급') || t.includes('시급') || t.includes('연봉') || t.includes('일급') || t.includes('급여') || t.includes('원')
    );
    salary = salaryTag ? salaryTag.replace(/^[가-힣]+\s*:\s*/, '') : '회사내규에 따름';
  }

  // 3. Occupation
  let occupation = item.occupation || item.jobRole || '';
  if (!occupation) {
    const occTag = tags.find(t => 
      t.includes('제조') || t.includes('생산') || t.includes('조작') || t.includes('기계') || 
      t.includes('용접') || t.includes('포장') || t.includes('농업') || t.includes('어업') || 
      t.includes('축산') || t.includes('식품') || t.includes('조리') || t.includes('서빙') || 
      t.includes('마케팅') || t.includes('사무') || t.includes('엔지니어링') || t.includes('디자인') ||
      t.includes('시설관리') || t.includes('간병') || t.includes('양식')
    );
    if (occTag) {
      occupation = occTag.replace(/\s*외\s*\+\s*\d+/, '').trim();
    } else {
      if (title.includes('용접') || title.includes('밀링') || title.includes('선반') || title.includes('가공') || title.includes('MCT')) {
        occupation = '기계·금속·재료';
      } else if (title.includes('전기') || title.includes('전자') || title.includes('통신') || title.includes('개발')) {
        occupation = '전기·전자·정보통신';
      } else if (title.includes('식품') || title.includes('가공') || title.includes('도축') || title.includes('화학')) {
        occupation = '화학·환경·섬유·식품가공';
      } else if (title.includes('농') || title.includes('과수') || title.includes('어선') || title.includes('양식') || title.includes('축산')) {
        occupation = '농림·어업·축산';
      } else if (title.includes('포장') || title.includes('조립') || title.includes('단순') || title.includes('검사')) {
        occupation = '제조·조립·단순노무';
      } else if (title.includes('서빙') || title.includes('주방') || title.includes('식당') || title.includes('요양')) {
        occupation = '서비스·외식·돌봄';
      } else {
        occupation = '제조·생산·단순';
      }
    }
  }

  // 4. Close Date
  let closeDate = item.closeDate || '';
  if (!closeDate) {
    const closeTag = tags.find(t => t.includes('마감') || t.includes('D-'));
    closeDate = closeTag ? closeTag : '채용시마감';
  }

  // 5. Reg Date
  const regDate = item.regDate || '2026.07.10';

  // 6. Safe URL
  let safeUrl = (item.url || item.link || '').trim();
  const wantedAuthNo = (item.wantedAuthNo || '').trim();
  if (item.source === 'work24' && !safeUrl.startsWith('https://www.work24.go.kr')) {
    safeUrl = wantedAuthNo
      ? `https://www.work24.go.kr/wk/a/b/1500/empDetailAuthView.do?wantedAuthNo=${encodeURIComponent(wantedAuthNo)}`
      : 'https://www.work24.go.kr';
  }
  if (!safeUrl) {
    safeUrl = 'https://www.work24.go.kr';
  }

  const source = item.source || (safeUrl.includes('work24.go.kr') ? 'work24' : safeUrl.includes('jobploy') ? 'jobploy' : '외국인채용');

  const uniqueSeed = wantedAuthNo || (item.id && !item.id.startsWith('work24_') ? item.id : '') || `${company}_${title}_${safeUrl}_${index}`;
  const id = `work24_${btoa(encodeURIComponent(uniqueSeed)).replace(/[/+=]/g, '_').substring(0, 32)}_${index}`;

  return {
    id,
    company,
    title,
    occupation,
    location,
    salary,
    regDate,
    closeDate,
    wantedAuthNo,
    url: safeUrl,
    link: safeUrl,
    source,
    tags: tags.length > 0 ? tags : ['외국인채용', occupation],
    imageUrl: item.imageUrl || '',
    content: item.content || item.description || ''
  };
}

// Get combined static fallback list (deduplicated)
export function getInitialFallbackJobs(): StandardJob[] {
  const allRaw: any[] = [];
  
  if (rawVisaJobs && Array.isArray((rawVisaJobs as any).jobs)) {
    allRaw.push(...(rawVisaJobs as any).jobs);
  }
  if (rawJobs && Array.isArray((rawJobs as any).jobs)) {
    allRaw.push(...(rawJobs as any).jobs);
  }

  const seen = new Set<string>();
  const result: StandardJob[] = [];

  allRaw.forEach((item, index) => {
    const parsed = parseRawJobItem(item, index);
    const dedupeKey = `${parsed.company}_${parsed.title}`.toLowerCase().replace(/\s+/g, '');
    if (!seen.has(dedupeKey)) {
      seen.add(dedupeKey);
      result.push(parsed);
    }
  });

  return result;
}
