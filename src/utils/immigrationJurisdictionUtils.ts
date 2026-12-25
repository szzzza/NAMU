import {
  ImmigrationOfficeType,
  WorkContact,
  WorkContactJurisdiction,
  WorkContactPhone,
} from '../types';

export const KOREA_SIDO_LIST: readonly string[] = [
  '서울특별시',
  '부산광역시',
  '대구광역시',
  '인천광역시',
  '광주광역시',
  '대전광역시',
  '울산광역시',
  '세종특별자치시',
  '경기도',
  '강원특별자치도',
  '충청북도',
  '충청남도',
  '전북특별자치도',
  '전라남도',
  '경상북도',
  '경상남도',
  '제주특별자치도',
] as const;

export const IMMIGRATION_OFFICE_TYPES: readonly Exclude<ImmigrationOfficeType, ''>[] = [
  '청',
  '사무소',
  '출장소',
] as const;

const SIDO_ALIAS_MAP: Record<string, string> = {
  서울: '서울특별시',
  서울시: '서울특별시',
  서울특별시: '서울특별시',
  부산: '부산광역시',
  부산시: '부산광역시',
  부산광역시: '부산광역시',
  대구: '대구광역시',
  대구시: '대구광역시',
  대구광역시: '대구광역시',
  인천: '인천광역시',
  인천시: '인천광역시',
  인천광역시: '인천광역시',
  광주: '광주광역시',
  광주시: '광주광역시',
  광주광역시: '광주광역시',
  대전: '대전광역시',
  대전시: '대전광역시',
  대전광역시: '대전광역시',
  울산: '울산광역시',
  울산시: '울산광역시',
  울산광역시: '울산광역시',
  세종: '세종특별자치시',
  세종시: '세종특별자치시',
  세종특별자치시: '세종특별자치시',
  경기: '경기도',
  경기도: '경기도',
  강원: '강원특별자치도',
  강원도: '강원특별자치도',
  강원특별자치도: '강원특별자치도',
  충북: '충청북도',
  충청북도: '충청북도',
  충남: '충청남도',
  충청남도: '충청남도',
  전북: '전북특별자치도',
  전라북도: '전북특별자치도',
  전북특별자치도: '전북특별자치도',
  전남: '전라남도',
  전라남도: '전라남도',
  경북: '경상북도',
  경상북도: '경상북도',
  경남: '경상남도',
  경상남도: '경상남도',
  제주: '제주특별자치도',
  제주도: '제주특별자치도',
  제주특별자치도: '제주특별자치도',
};

const SORTED_SIDO_ALIASES = Object.keys(SIDO_ALIAS_MAP).sort((a, b) => b.length - a.length);

export function normalizeSido(raw: string | undefined | null): string {
  const cleaned = String(raw || '').trim().replace(/\s+/g, '');
  if (!cleaned) return '';
  return SIDO_ALIAS_MAP[cleaned] || cleaned;
}

export function isKnownSido(raw: string | undefined | null): boolean {
  const cleaned = String(raw || '').trim().replace(/\s+/g, '');
  return Boolean(cleaned && SIDO_ALIAS_MAP[cleaned]);
}

function stripLeadingPostalCode(address: string): string {
  return address
    .replace(/^\s*[\[(]?\d{5,6}[\])]?\s*/u, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseKoreanAddressParts(rawAddress: string | undefined | null): {
  sido: string;
  restTokens: string[];
} {
  const cleaned = stripLeadingPostalCode(String(rawAddress || ''));
  if (!cleaned) {
    return { sido: '', restTokens: [] };
  }

  const tokens = cleaned.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) {
    return { sido: '', restTokens: [] };
  }

  // Case 1: first token is an exact known 시·도 alias
  if (SIDO_ALIAS_MAP[tokens[0]]) {
    return {
      sido: SIDO_ALIAS_MAP[tokens[0]],
      restTokens: tokens.slice(1),
    };
  }

  // Case 2: 시·도 attached without space to 시·군·구 (e.g., "서울시강남구 ...")
  for (const alias of SORTED_SIDO_ALIASES) {
    if (tokens[0].startsWith(alias) && tokens[0].length > alias.length) {
      const remainder = tokens[0].slice(alias.length);
      return {
        sido: SIDO_ALIAS_MAP[alias],
        restTokens: [remainder, ...tokens.slice(1)],
      };
    }
  }

  // Case 3: 시·도 appears as a later token (rare prefix like "대한민국 서울특별시 ...")
  for (let i = 1; i < Math.min(tokens.length, 3); i++) {
    if (SIDO_ALIAS_MAP[tokens[i]]) {
      return {
        sido: SIDO_ALIAS_MAP[tokens[i]],
        restTokens: tokens.slice(i + 1),
      };
    }
  }

  return { sido: '', restTokens: tokens };
}

export function parseJurisdictionString(raw: string): WorkContactJurisdiction | null {
  const cleaned = String(raw || '').trim().replace(/\s+/g, ' ');
  if (!cleaned) return null;

  const { sido, restTokens } = parseKoreanAddressParts(cleaned);
  if (sido) {
    return {
      sido,
      sigungu: restTokens.join(' ').trim(),
    };
  }

  const parts = cleaned.split(' ');
  return {
    sido: normalizeSido(parts[0]),
    sigungu: parts.slice(1).join(' ').trim(),
  };
}

export function formatJurisdiction(j: WorkContactJurisdiction): string {
  const sido = normalizeSido(j.sido);
  const sigungu = String(j.sigungu || '').trim();
  if (!sido && !sigungu) return '';
  return sigungu ? `${sido} ${sigungu}` : sido;
}

export function serializeJurisdictions(jurisdictions?: WorkContactJurisdiction[]): string {
  if (!Array.isArray(jurisdictions) || jurisdictions.length === 0) return '';
  return jurisdictions
    .map((j) => formatJurisdiction(j))
    .filter(Boolean)
    .join('; ');
}

export function parseJurisdictionsCell(raw: string | undefined | null): WorkContactJurisdiction[] {
  const text = String(raw || '').trim();
  if (!text) return [];
  const items = text
    .split(/[;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const result: WorkContactJurisdiction[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    const parsed = parseJurisdictionString(item);
    if (!parsed || !parsed.sido) continue;
    const key = `${parsed.sido}|${parsed.sigungu || ''}`;
    if (!seen.has(key)) {
      seen.add(key);
      result.push(parsed);
    }
  }
  return result;
}

export function serializePhones(phones?: WorkContactPhone[]): string {
  if (!Array.isArray(phones) || phones.length === 0) return '';
  return phones
    .map((p) => {
      const label = String(p.label || '').trim();
      const number = String(p.number || '').trim();
      if (!number) return '';
      return label ? `${label}:${number}` : number;
    })
    .filter(Boolean)
    .join('; ');
}

export function parsePhonesCell(raw: string | undefined | null): WorkContactPhone[] {
  const text = String(raw || '').trim();
  if (!text) return [];
  const entries = text
    .split(/[;\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const phones: WorkContactPhone[] = [];
  for (const entry of entries) {
    const colonIdx = entry.indexOf(':');
    if (colonIdx !== -1) {
      const label = entry.slice(0, colonIdx).trim();
      const number = entry.slice(colonIdx + 1).trim();
      if (number) {
        phones.push({ label: label || '대표전화', number });
      }
    } else {
      phones.push({ label: '대표전화', number: entry });
    }
  }
  return phones;
}

function getJurisdictionMatchScore(
  addrSido: string,
  addrRestTokens: string[],
  jurisdiction: WorkContactJurisdiction
): number {
  const jSido = normalizeSido(jurisdiction.sido);
  if (!jSido || jSido !== addrSido) return 0;

  const jSigungu = String(jurisdiction.sigungu || '').trim().replace(/\s+/g, ' ');
  if (!jSigungu) {
    // 시·도 전체 관할
    return 1;
  }

  if (addrRestTokens.length === 0) return 0;

  const jParts = jSigungu.split(' ').filter(Boolean);
  const firstToken = addrRestTokens[0] || '';
  const secondToken = addrRestTokens[1] || '';

  if (jParts.length >= 2) {
    // 예: "수원시 영통구"
    const joined = jParts.join('');
    if (
      (firstToken === jParts[0] && secondToken === jParts[1]) ||
      firstToken === joined
    ) {
      return 3;
    }
    return 0;
  }

  // 단일 시·군·구 (예: "종로구", "수원시", "화성시", "가평군", 또는 "영통구")
  const single = jParts[0];
  if (firstToken === single) {
    return 2;
  }

  // 주소에 "수원시영통구"처럼 붙어 있고 관할이 "수원시"인 경우
  if (single.endsWith('시') && firstToken.startsWith(single) && firstToken.endsWith('구')) {
    return 2;
  }

  // 주소에 "경기도 수원시 영통구"이고 관할이 "영통구"만 적힌 경우
  if (firstToken.endsWith('시') && secondToken === single && single.endsWith('구')) {
    return 2;
  }

  return 0;
}

export interface ImmigrationOfficeMatchResult {
  status: 'matched' | 'ambiguous' | 'none';
  office: WorkContact | null;
  candidates: WorkContact[];
}

export function matchWorkContactByAddress(
  rawAddress: string | undefined | null,
  contacts: WorkContact[],
  category: 'immigration' | 'jobcenter'
): ImmigrationOfficeMatchResult {
  const { sido: addrSido, restTokens } = parseKoreanAddressParts(rawAddress);
  if (!addrSido) {
    return { status: 'none', office: null, candidates: [] };
  }

  const targetOffices = contacts.filter((c) => c.category === category);
  if (targetOffices.length === 0) {
    return { status: 'none', office: null, candidates: [] };
  }

  let bestScore = 0;
  let matchedOffices: WorkContact[] = [];

  for (const office of targetOffices) {
    const jurisdictions = office.jurisdictions || [];
    if (jurisdictions.length === 0) continue;

    let officeBest = 0;
    for (const j of jurisdictions) {
      const score = getJurisdictionMatchScore(addrSido, restTokens, j);
      if (score > officeBest) {
        officeBest = score;
      }
    }

    if (officeBest > 0) {
      if (officeBest > bestScore) {
        bestScore = officeBest;
        matchedOffices = [office];
      } else if (officeBest === bestScore) {
        matchedOffices.push(office);
      }
    }
  }

  if (matchedOffices.length === 1) {
    return { status: 'matched', office: matchedOffices[0], candidates: matchedOffices };
  }
  if (matchedOffices.length > 1) {
    return { status: 'ambiguous', office: null, candidates: matchedOffices };
  }
  return { status: 'none', office: null, candidates: [] };
}

export function matchImmigrationOfficeByAddress(
  rawAddress: string | undefined | null,
  contacts: WorkContact[]
): ImmigrationOfficeMatchResult {
  return matchWorkContactByAddress(rawAddress, contacts, 'immigration');
}

export function isE9Visa(visaType: string | undefined | null): boolean {
  const cleaned = String(visaType || '').trim().toUpperCase();
  if (!cleaned) return false;
  const code = cleaned.split(/[\s(]/)[0];
  return code === 'E-9' || code.startsWith('E-9-');
}

export const WORKPLACE_JURISDICTION_TARGET_VISAS = new Set([
  'F-2-R',
  'E-7-4',
  'E-7-4R',
]);

const WORKPLACE_JURISDICTION_TARGET_COMPACT_VISAS = new Set([
  'F2R',
  'E74',
  'E74R',
]);

export function isWorkplaceJurisdictionImmigrationTask(
  taskContent: string | undefined | null,
  targetVisaType: string | undefined | null
): boolean {
  const normalizedContent = String(taskContent || '').trim().replace(/\s+/g, ' ');
  if (normalizedContent !== '체류자격 변경허가') return false;

  const cleanedVisa = String(targetVisaType || '').trim().toUpperCase();
  if (!cleanedVisa) return false;

  const code = cleanedVisa.split(/[\s(]/)[0];
  if (WORKPLACE_JURISDICTION_TARGET_VISAS.has(code)) return true;

  const compact = code.replace(/-/g, '');
  return WORKPLACE_JURISDICTION_TARGET_COMPACT_VISAS.has(compact);
}

export function cleanTelHref(phoneNumber: string): string {
  return String(phoneNumber || '').replace(/[^\d+*#]/g, '');
}
