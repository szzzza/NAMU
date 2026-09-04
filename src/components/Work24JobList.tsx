import React, { useState, useEffect, useMemo, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Briefcase, 
  ExternalLink, 
  RefreshCw, 
  MapPin, 
  Banknote, 
  CalendarDays, 
  Clock, 
  Search, 
  ChevronDown, 
  Check, 
  X, 
  Download,
  AlertCircle,
  Building2,
  Sparkles,
  ShieldAlert,
  ShieldCheck
} from 'lucide-react';
import * as XLSX from 'xlsx';
import axios from 'axios';
import { onAuthStateChanged } from 'firebase/auth';
import { doc, getDoc, collection, getDocs, query, where } from 'firebase/firestore';
import { auth, db } from '../firebase';
import { cn } from '../lib/utils';
import { Work24Job } from '../types';
import { getInitialFallbackJobs, parseRawJobItem } from '../utils/jobDataHelper';

export default function Work24JobList() {
  const [jobs, setJobs] = useState<Work24Job[]>(() => {
    return getInitialFallbackJobs() as Work24Job[];
  });
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [forceSyncing, setForceSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(() => new Date().toISOString());
  const [isCached, setIsCached] = useState<boolean>(true);
  const [isAdmin, setIsAdmin] = useState<boolean>(false);
  
  // 중복 클릭 방지용 Ref
  const isRequestInProgressRef = useRef(false);

  // 검색 및 정렬 상태
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'recent' | 'deadline' | 'company'>('recent');
  const [selectedOccupation, setSelectedOccupation] = useState<string>('전체');
  const [selectedLocation, setSelectedLocation] = useState<string>('전체');
  
  // 드롭다운 열림 상태
  const [openDropdown, setOpenDropdown] = useState<'sort' | 'occupation' | 'location' | null>(null);
  
  // 엑셀 다운로드 진행 상태
  const [downloadingExcel, setDownloadingExcel] = useState(false);

  // 현재 사용자 관리자 권한 확인
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (user) {
        try {
          const userDoc = await getDoc(doc(db, 'users', user.uid));
          if (userDoc.exists() && userDoc.data()?.role === 'admin') {
            setIsAdmin(true);
          } else {
            setIsAdmin(false);
          }
        } catch (e) {
          setIsAdmin(false);
        }
      } else {
        setIsAdmin(false);
      }
    });
    return () => unsubscribe();
  }, []);

  // HTML 태그 및 서버 덤프 제거 유틸리티
  const sanitizeErrorMessage = (msg: any): string => {
    if (!msg || typeof msg !== 'string') {
      return '고용24 채용정보를 불러오는 데 실패했습니다. 잠시 후 다시 시도해 주세요.';
    }
    if (msg.includes('<') || msg.includes('html') || msg.includes('<!DOCTYPE')) {
      return '고용24 서버가 일시적으로 원활하지 않거나 점검 중입니다. 잠시 후 다시 시도해 주세요.';
    }
    return msg;
  };

  // 고용24 채용정보 조회 함수
  // 1. API(/api/recruitment/work24) 호출 성공 시 API 결과 사용
  // 2. Vercel 등에서 API 오류(500/504) 발생 시 Firestore work24_jobs 및 jobs(site=='work24') 직접 조회
  // 3. API와 Firestore 모두 실패한 경우에만 에러 메시지 표시하고, 실제 데이터 0건과 오류를 명확히 구분
  const fetchWork24Jobs = async (force: boolean = false) => {
    if (isRequestInProgressRef.current) return;
    isRequestInProgressRef.current = true;

    if (force) {
      setForceSyncing(true);
    } else {
      setRefreshing(true);
    }
    setError(null);

    let fetchedJobs: Work24Job[] | null = null;
    let fromCache = true;
    let syncTime = new Date().toISOString();
    let apiError: any = null;

    // 1단계: 백엔드 API (/api/recruitment/work24) 호출
    try {
      let headers: Record<string, string> = {};
      if (force) {
        const currentUser = auth.currentUser;
        if (currentUser) {
          const token = await currentUser.getIdToken(true);
          headers['Authorization'] = `Bearer ${token}`;
        }
      }

      const response = await axios.get('/api/recruitment/work24', {
        params: { force: force ? 'true' : undefined, limit: 100 },
        headers,
        timeout: 6000
      });

      if (response.data && Array.isArray(response.data.jobs)) {
        fetchedJobs = response.data.jobs.map((j: any) => {
          let url = (j.url || j.link || '').trim();
          if (j.wantedAuthNo && !url.startsWith('https://www.work24.go.kr')) {
            const authNo = (j.wantedAuthNo || '').trim();
            url = authNo 
              ? `https://www.work24.go.kr/wk/a/b/1500/empDetailAuthView.do?wantedAuthNo=${encodeURIComponent(authNo)}`
              : 'https://www.work24.go.kr';
          }
          return {
            company: j.company || '구인기업',
            title: j.title || '채용공고',
            occupation: j.occupation || '제조·생산·기술',
            location: j.location || '',
            salary: j.salary || '회사내규에 따름',
            regDate: j.regDate || '',
            closeDate: j.closeDate || '',
            wantedAuthNo: j.wantedAuthNo || '',
            url: url || 'https://www.work24.go.kr'
          } as Work24Job;
        });
        fromCache = !!response.data.cached;
        syncTime = response.data.lastSyncAt || syncTime;
      }
    } catch (err: any) {
      apiError = err;
      console.warn('[Work24] Server API fetch failed (Vercel serverless or network), attempting Firestore direct query fallback...', err?.message);
    }

    // 2단계: API 호출 실패 시 Firestore 직접 조회 Fallback
    if (fetchedJobs === null) {
      let firestoreError: any = null;
      let fsJobs: Work24Job[] = [];

      try {
        // (1) work24_jobs 컬렉션 조회
        const snap = await getDocs(collection(db, 'work24_jobs'));
        if (!snap.empty) {
          fsJobs = snap.docs.map(docSnap => {
            const data = docSnap.data() as any;
            let url = (data.url || data.link || '').trim();
            if (data.wantedAuthNo && !url.startsWith('https://www.work24.go.kr')) {
              const authNo = (data.wantedAuthNo || '').trim();
              url = authNo 
                ? `https://www.work24.go.kr/wk/a/b/1500/empDetailAuthView.do?wantedAuthNo=${encodeURIComponent(authNo)}`
                : 'https://www.work24.go.kr';
            }
            return {
              company: data.company || '구인기업',
              title: data.title || '채용공고',
              occupation: data.occupation || '제조·생산·기술',
              location: data.location || '',
              salary: data.salary || '회사내규에 따름',
              regDate: data.regDate || '',
              closeDate: data.closeDate || '',
              wantedAuthNo: data.wantedAuthNo || docSnap.id,
              url: url || 'https://www.work24.go.kr'
            } as Work24Job;
          });
        }

        // (2) 만약 work24_jobs에 문서가 없으면 jobs 컬렉션에서 site == 'work24' 쿼리
        if (fsJobs.length === 0) {
          try {
            const qSite = query(collection(db, 'jobs'), where('site', '==', 'work24'));
            const snapSite = await getDocs(qSite);
            if (!snapSite.empty) {
              fsJobs = snapSite.docs.map(docSnap => {
                const data = docSnap.data() as any;
                let url = (data.url || data.link || '').trim();
                if (data.wantedAuthNo && !url.startsWith('https://www.work24.go.kr')) {
                  const authNo = (data.wantedAuthNo || '').trim();
                  url = authNo 
                    ? `https://www.work24.go.kr/wk/a/b/1500/empDetailAuthView.do?wantedAuthNo=${encodeURIComponent(authNo)}`
                    : 'https://www.work24.go.kr';
                }
                return {
                  company: data.company || data.companyName || '구인기업',
                  title: data.title || data.jobTitle || '채용공고',
                  occupation: data.occupation || data.jobRole || '제조·생산·기술',
                  location: data.location || data.address || '',
                  salary: data.salary || '회사내규에 따름',
                  regDate: data.regDate || data.createdAt?.substring(0, 10) || '',
                  closeDate: data.closeDate || '',
                  wantedAuthNo: data.wantedAuthNo || docSnap.id,
                  url: url || 'https://www.work24.go.kr'
                } as Work24Job;
              });
            }
          } catch (siteErr) {
            console.warn('[Work24] jobs collection site==work24 query error:', siteErr);
          }
        }

        // 등록일 기준 내림차순 정렬
        fsJobs.sort((a, b) => (b.regDate || '').localeCompare(a.regDate || ''));
        fetchedJobs = fsJobs;
        fromCache = true;
      } catch (fsErr: any) {
        firestoreError = fsErr;
        console.error('[Work24] Firestore direct query failed:', fsErr);
      }

      // 3단계: API도 실패하고 Firestore 조회도 에러로 실패한 경우에만 에러 메시지 설정
      if (firestoreError && fetchedJobs === null) {
        const rawMsg = apiError?.response?.data?.message || apiError?.message || firestoreError?.message;
        setError(sanitizeErrorMessage(rawMsg));
      }
    }

    // 결과 상태 반영
    if (fetchedJobs !== null) {
      setJobs(fetchedJobs);
      setLastSyncAt(syncTime);
      setIsCached(fromCache);
      setError(null);
    }

    setLoading(false);
    setRefreshing(false);
    setForceSyncing(false);
    isRequestInProgressRef.current = false;
  };

  useEffect(() => {
    fetchWork24Jobs(false);
  }, []);

  // 외부 클릭 시 드롭다운 닫기
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (openDropdown && !(e.target as Element).closest('.work24-filter-container')) {
        setOpenDropdown(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [openDropdown]);

  // 고유 직종 및 지역 목록 추출
  const occupationOptions = useMemo(() => {
    const set = new Set<string>();
    jobs.forEach(j => {
      if (j.occupation && j.occupation.trim()) {
        set.add(j.occupation.trim());
      }
    });
    return ['전체', ...Array.from(set)];
  }, [jobs]);

  const locationOptions = useMemo(() => {
    const set = new Set<string>();
    jobs.forEach(j => {
      if (j.location && j.location.trim()) {
        const primaryLoc = j.location.trim().split(' ')[0];
        if (primaryLoc) set.add(primaryLoc);
      }
    });
    return ['전체', ...Array.from(set)];
  }, [jobs]);

  // 날짜 파싱 유틸리티 (등록일 정렬용)
  const parseDateScore = (dateStr?: string): number => {
    if (!dateStr) return 0;
    const clean = dateStr.replace(/[^0-9]/g, '');
    if (clean.length === 6) return parseInt('20' + clean, 10);
    if (clean.length === 8) return parseInt(clean, 10);
    const parsed = Date.parse(dateStr);
    return isNaN(parsed) ? 0 : parsed;
  };

  // 마감일 우선순위 스코어 (마감 임박순 정렬용)
  const parseDeadlineScore = (closeStr?: string): number => {
    if (!closeStr) return 9999999999;
    const trimmed = closeStr.trim();
    if (trimmed.includes('채용시') || trimmed.includes('상시') || trimmed.includes('수시')) {
      return 9999999990;
    }
    const clean = trimmed.replace(/[^0-9]/g, '');
    if (clean.length === 6) return parseInt('20' + clean, 10);
    if (clean.length === 8) return parseInt(clean, 10);
    const parsed = Date.parse(trimmed);
    return isNaN(parsed) ? 9999999999 : parsed;
  };

  // 검색 및 정렬 필터링 (회사명, 채용제목, 직종, 근무지역)
  const filteredAndSortedJobs = useMemo(() => {
    let result = jobs.filter(job => {
      // 1. 검색어 필터 (회사명, 채용제목, 직종, 근무지역)
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const inCompany = (job.company || '').toLowerCase().includes(q);
        const inTitle = (job.title || '').toLowerCase().includes(q);
        const inOccupation = (job.occupation || '').toLowerCase().includes(q);
        const inLocation = (job.location || '').toLowerCase().includes(q);

        if (!inCompany && !inTitle && !inOccupation && !inLocation) {
          return false;
        }
      }

      // 2. 직종 필터
      if (selectedOccupation !== '전체') {
        if (!job.occupation || !job.occupation.includes(selectedOccupation)) {
          return false;
        }
      }

      // 3. 근무지역 필터
      if (selectedLocation !== '전체') {
        if (!job.location || !job.location.includes(selectedLocation)) {
          return false;
        }
      }

      return true;
    });

    // 정렬 (최신 등록순 / 마감 임박순 / 회사명순) - 기본값: 최신 등록순
    return [...result].sort((a, b) => {
      if (sortBy === 'recent') {
        const scoreA = parseDateScore(a.regDate);
        const scoreB = parseDateScore(b.regDate);
        if (scoreB !== scoreA) return scoreB - scoreA;
        return (b.wantedAuthNo || '').localeCompare(a.wantedAuthNo || '');
      } else if (sortBy === 'deadline') {
        const scoreA = parseDeadlineScore(a.closeDate);
        const scoreB = parseDeadlineScore(b.closeDate);
        if (scoreA !== scoreB) return scoreA - scoreB;
        return parseDateScore(b.regDate) - parseDateScore(a.regDate);
      } else if (sortBy === 'company') {
        return (a.company || '').localeCompare(b.company || '', 'ko');
      }
      return 0;
    });
  }, [jobs, searchQuery, sortBy, selectedOccupation, selectedLocation]);

  // 엑셀 다운로드
  const downloadExcel = () => {
    if (downloadingExcel || filteredAndSortedJobs.length === 0) return;
    setDownloadingExcel(true);

    try {
      const data = filteredAndSortedJobs.map((job, idx) => ({
        'No': idx + 1,
        '출처': '고용24',
        '공고번호': job.wantedAuthNo || '-',
        '회사명': job.company || '-',
        '채용제목': job.title || '-',
        '직종': job.occupation || '-',
        '근무지역': job.location || '-',
        '급여': job.salary || '회사내규에 따름',
        '등록일': job.regDate || '-',
        '마감일': job.closeDate || '채용시까지',
        '원문링크': job.url || '-'
      }));

      const worksheet = XLSX.utils.json_to_sheet(data);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, '고용24_채용정보');
      
      const nowStr = new Date().toISOString().replace(/[:.T-]/g, '').slice(0, 14);
      XLSX.writeFile(workbook, `고용24_채용공고_${nowStr}.xlsx`);
    } catch (err) {
      console.error('[Work24] Excel export failed:', err);
      alert('엑셀 파일 생성 중 오류가 발생했습니다.');
    } finally {
      setDownloadingExcel(false);
    }
  };

  // 날짜 포맷 (마지막 수집일시)
  const formatDateTime = (isoString?: string | null) => {
    if (!isoString) return '';
    try {
      const date = new Date(isoString);
      if (isNaN(date.getTime())) return isoString;
      const yyyy = date.getFullYear();
      const mm = String(date.getMonth() + 1).padStart(2, '0');
      const dd = String(date.getDate()).padStart(2, '0');
      const hh = String(date.getHours()).padStart(2, '0');
      const min = String(date.getMinutes()).padStart(2, '0');
      return `${yyyy}.${mm}.${dd} ${hh}:${min}`;
    } catch {
      return isoString;
    }
  };

  const isBusy = refreshing || forceSyncing || loading;

  return (
    <div className="space-y-6">
      {/* 상단 헤더 & 컨트롤 바 */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-xl font-bold text-neutral-900 dark:text-white flex items-center gap-2.5">
              <span className="inline-flex items-center justify-center px-2.5 py-0.5 rounded-md text-xs font-bold bg-blue-600 text-white">
                고용24
              </span>
              채용정보
            </h3>
            <span className="text-xs px-2.5 py-0.5 rounded-full font-semibold bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300">
              총 {filteredAndSortedJobs.length}건 {filteredAndSortedJobs.length !== jobs.length && `(전체 ${jobs.length}건)`}
            </span>
          </div>
          <div className="flex items-center gap-2 mt-1.5 text-xs text-neutral-500 dark:text-neutral-400">
            {lastSyncAt && (
              <span className="font-medium">마지막 수집: {formatDateTime(lastSyncAt)}</span>
            )}
            {isCached && (
              <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 rounded">
                <Sparkles size={11} /> 30분 캐시
              </span>
            )}
          </div>
        </div>

        {/* 액션 버튼 */}
        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={downloadExcel}
            disabled={downloadingExcel || filteredAndSortedJobs.length === 0}
            title="엑셀 다운로드"
            className="flex items-center gap-1.5 px-3.5 py-2 bg-green-50 dark:bg-green-900/30 text-green-700 dark:text-green-300 border border-green-200 dark:border-green-800 rounded-xl hover:bg-green-100 dark:hover:bg-green-900/50 transition-colors text-xs font-semibold disabled:opacity-50"
          >
            <Download size={14} />
            엑셀 저장
          </button>

          {/* 일반 사용자/관리자 캐시 새로고침 (화살표 아이콘만 회전, 중복 클릭 방지) */}
          <button
            onClick={() => fetchWork24Jobs(false)}
            disabled={isBusy}
            title="캐시 데이터 다시 불러오기"
            className="flex items-center gap-1.5 px-3.5 py-2 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl hover:bg-neutral-50 dark:hover:bg-neutral-700 transition-colors text-xs font-semibold text-neutral-700 dark:text-neutral-200 disabled:opacity-50 shadow-sm"
          >
            <RefreshCw size={14} className={refreshing ? "animate-spin text-blue-600" : ""} />
            새로고침
          </button>

          {/* 관리자 전용 강제 수집 버튼 (서버 실시간 수집) */}
          {isAdmin && (
            <button
              onClick={() => fetchWork24Jobs(true)}
              disabled={isBusy}
              title="관리자 전용: 고용24 실시간 강제 수집"
              className="flex items-center gap-1.5 px-3.5 py-2 bg-blue-50 dark:bg-blue-900/30 border border-blue-200 dark:border-blue-700 text-blue-700 dark:text-blue-300 rounded-xl hover:bg-blue-100 dark:hover:bg-blue-900/50 transition-colors text-xs font-bold disabled:opacity-50 shadow-sm"
            >
              <RefreshCw size={14} className={forceSyncing ? "animate-spin text-blue-600" : ""} />
              <ShieldCheck size={14} className="text-blue-600 dark:text-blue-400" />
              강제 수집
            </button>
          )}
        </div>
      </div>

      {/* 검색 & 필터 & 정렬 영역 */}
      <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-4 shadow-sm flex flex-col gap-3 relative z-20 work24-filter-container">
        {/* 상단 필터 컨트롤 */}
        <div className="flex flex-wrap items-center gap-2.5">
          {/* 정렬 드롭다운 (최신 등록순 / 마감 임박순 / 회사명순) */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setOpenDropdown(openDropdown === 'sort' ? null : 'sort')}
              className="flex items-center gap-2 px-3.5 py-2 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl hover:bg-neutral-100 dark:hover:bg-neutral-700 transition-colors text-xs font-medium min-w-[130px] justify-between text-neutral-800 dark:text-neutral-200"
            >
              <span className="text-neutral-500 dark:text-neutral-400">정렬:</span>
              <span className="font-bold text-blue-600 dark:text-blue-400">
                {sortBy === 'recent' ? '최신 등록순' : sortBy === 'deadline' ? '마감 임박순' : '회사명순'}
              </span>
              <ChevronDown size={14} className="text-neutral-400" />
            </button>

            <AnimatePresence>
              {openDropdown === 'sort' && (
                <motion.div
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 4 }}
                  transition={{ duration: 0.15 }}
                  className="absolute top-full left-0 mt-1.5 w-44 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl shadow-xl overflow-hidden p-1 z-50"
                >
                  <button
                    onClick={() => { setSortBy('recent'); setOpenDropdown(null); }}
                    className={cn(
                      "w-full flex items-center justify-between px-3 py-2 text-xs rounded-lg transition-colors",
                      sortBy === 'recent'
                        ? "text-blue-600 dark:text-blue-400 font-bold bg-blue-50 dark:bg-blue-900/30"
                        : "text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                    )}
                  >
                    최신 등록순
                    {sortBy === 'recent' && <Check size={14} />}
                  </button>
                  <button
                    onClick={() => { setSortBy('deadline'); setOpenDropdown(null); }}
                    className={cn(
                      "w-full flex items-center justify-between px-3 py-2 text-xs rounded-lg transition-colors",
                      sortBy === 'deadline'
                        ? "text-blue-600 dark:text-blue-400 font-bold bg-blue-50 dark:bg-blue-900/30"
                        : "text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                    )}
                  >
                    마감 임박순
                    {sortBy === 'deadline' && <Check size={14} />}
                  </button>
                  <button
                    onClick={() => { setSortBy('company'); setOpenDropdown(null); }}
                    className={cn(
                      "w-full flex items-center justify-between px-3 py-2 text-xs rounded-lg transition-colors",
                      sortBy === 'company'
                        ? "text-blue-600 dark:text-blue-400 font-bold bg-blue-50 dark:bg-blue-900/30"
                        : "text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                    )}
                  >
                    회사명순
                    {sortBy === 'company' && <Check size={14} />}
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* 직종 필터 */}
          {occupationOptions.length > 2 && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setOpenDropdown(openDropdown === 'occupation' ? null : 'occupation')}
                className="flex items-center gap-2 px-3.5 py-2 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-colors text-xs font-medium min-w-[110px] justify-between text-neutral-800 dark:text-neutral-200"
              >
                <span className="text-neutral-500 dark:text-neutral-400">직종:</span>
                <span className="font-bold text-neutral-900 dark:text-white truncate max-w-[90px]">
                  {selectedOccupation}
                </span>
                <ChevronDown size={14} className="text-neutral-400" />
              </button>

              <AnimatePresence>
                {openDropdown === 'occupation' && (
                  <motion.div
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 4 }}
                    transition={{ duration: 0.15 }}
                    className="absolute top-full left-0 mt-1.5 w-60 max-h-60 overflow-y-auto bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl shadow-xl p-1 z-50"
                  >
                    {occupationOptions.map(occ => (
                      <button
                        key={occ}
                        onClick={() => { setSelectedOccupation(occ); setOpenDropdown(null); }}
                        className={cn(
                          "w-full flex items-center justify-between px-3 py-2 text-xs rounded-lg transition-colors truncate",
                          selectedOccupation === occ
                            ? "text-blue-600 dark:text-blue-400 font-bold bg-blue-50 dark:bg-blue-900/30"
                            : "text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                        )}
                      >
                        <span className="truncate">{occ}</span>
                        {selectedOccupation === occ && <Check size={14} className="shrink-0" />}
                      </button>
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}

          {/* 근무지역 필터 */}
          {locationOptions.length > 2 && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setOpenDropdown(openDropdown === 'location' ? null : 'location')}
                className="flex items-center gap-2 px-3.5 py-2 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-colors text-xs font-medium min-w-[110px] justify-between text-neutral-800 dark:text-neutral-200"
              >
                <span className="text-neutral-500 dark:text-neutral-400">지역:</span>
                <span className="font-bold text-neutral-900 dark:text-white truncate max-w-[80px]">
                  {selectedLocation}
                </span>
                <ChevronDown size={14} className="text-neutral-400" />
              </button>

              <AnimatePresence>
                {openDropdown === 'location' && (
                  <motion.div
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 4 }}
                    transition={{ duration: 0.15 }}
                    className="absolute top-full left-0 mt-1.5 w-48 max-h-60 overflow-y-auto bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl shadow-xl p-1 z-50"
                  >
                    {locationOptions.map(loc => (
                      <button
                        key={loc}
                        onClick={() => { setSelectedLocation(loc); setOpenDropdown(null); }}
                        className={cn(
                          "w-full flex items-center justify-between px-3 py-2 text-xs rounded-lg transition-colors",
                          selectedLocation === loc
                            ? "text-blue-600 dark:text-blue-400 font-bold bg-blue-50 dark:bg-blue-900/30"
                            : "text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                        )}
                      >
                        <span>{loc}</span>
                        {selectedLocation === loc && <Check size={14} />}
                      </button>
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}

          {/* 초기화 버튼 */}
          {(searchQuery || selectedOccupation !== '전체' || selectedLocation !== '전체' || sortBy !== 'recent') && (
            <button
              onClick={() => {
                setSearchQuery('');
                setSelectedOccupation('전체');
                setSelectedLocation('전체');
                setSortBy('recent');
              }}
              className="text-xs text-neutral-500 hover:text-neutral-800 dark:text-neutral-400 dark:hover:text-neutral-200 px-2 py-1 underline underline-offset-2 ml-auto"
            >
              필터 초기화
            </button>
          )}
        </div>

        {/* 통합 검색바 (회사명, 채용제목, 직종, 근무지역) */}
        <div className="relative w-full">
          <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-neutral-400">
            <Search size={16} />
          </div>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="회사명, 채용제목, 직종, 근무지역으로 검색하세요..."
            className="w-full pl-10 pr-10 py-2.5 bg-neutral-50 dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-sm text-neutral-900 dark:text-white placeholder:text-neutral-400 transition-all"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200"
            >
              <div className="bg-neutral-200 dark:bg-neutral-700 rounded-full p-0.5">
                <X size={12} />
              </div>
            </button>
          )}
        </div>
      </div>

      {/* 상태별 뷰: 로딩 / 에러 / 결과 없음 / 카드 그리드 */}
      {loading && jobs.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-28 text-neutral-500 bg-white dark:bg-neutral-900 rounded-2xl border border-neutral-100 dark:border-neutral-800">
          <RefreshCw size={36} className="animate-spin text-blue-600 mb-3" />
          <p className="text-sm font-semibold text-neutral-700 dark:text-neutral-300">고용24 채용정보를 불러오는 중입니다...</p>
          <p className="text-xs text-neutral-400 mt-1">Firestore에 저장된 최신 공고 데이터를 동기화합니다.</p>
        </div>
      ) : error && jobs.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-neutral-500 bg-white dark:bg-neutral-900 rounded-2xl border border-red-100 dark:border-red-900/30 p-6">
          <AlertCircle size={44} className="text-red-500 mb-3" />
          <p className="text-base font-bold text-neutral-900 dark:text-white">채용정보를 불러올 수 없습니다</p>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1 max-w-md text-center">{error}</p>
          <button
            onClick={() => fetchWork24Jobs(false)}
            className="mt-4 px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-colors shadow-sm"
          >
            다시 시도
          </button>
        </div>
      ) : filteredAndSortedJobs.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-24 text-neutral-500 bg-white dark:bg-neutral-900 rounded-2xl border border-neutral-200 dark:border-neutral-800">
          <Search size={44} className="mb-3 text-neutral-300 dark:text-neutral-700" />
          <p className="text-base font-bold text-neutral-800 dark:text-neutral-200">일치하는 채용공고가 없습니다</p>
          <p className="text-xs text-neutral-400 mt-1">검색어를 변경하거나 필터를 초기화해 보세요.</p>
          {(searchQuery || selectedOccupation !== '전체' || selectedLocation !== '전체') && (
            <button
              onClick={() => {
                setSearchQuery('');
                setSelectedOccupation('전체');
                setSelectedLocation('전체');
              }}
              className="mt-4 px-4 py-2 bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-neutral-800 dark:text-neutral-200 rounded-xl text-xs font-semibold transition-colors"
            >
              검색 조건 초기화
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 relative z-10">
          {filteredAndSortedJobs.map((job, idx) => {
            const isClosingSoon = job.closeDate && !job.closeDate.includes('채용시') && !job.closeDate.includes('상시');
            const safeUrl = job.url?.startsWith('https://www.work24.go.kr') ? job.url : 'https://www.work24.go.kr';
            
            return (
              <motion.a
                key={job.wantedAuthNo || safeUrl || `job-${idx}`}
                href={safeUrl}
                target="_blank"
                rel="noopener noreferrer"
                initial={{ opacity: 0, y: 15 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.25, delay: Math.min((idx % 12) * 0.04, 0.4) }}
                className="group relative flex flex-col justify-between p-5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl cursor-pointer transition-all duration-200 hover:-translate-y-1.5 hover:border-blue-500 dark:hover:border-blue-400 hover:shadow-xl hover:shadow-blue-500/10"
              >
                {/* 상단 뱃지 및 외부링크 아이콘 */}
                <div>
                  <div className="flex items-center justify-between gap-2 mb-3">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {/* 고용24 뱃지 */}
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                        고용24
                      </span>
                      {/* 마감 상태 뱃지 */}
                      {isClosingSoon ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                          {job.closeDate} 마감
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400">
                          {job.closeDate || '채용시까지'}
                        </span>
                      )}
                    </div>

                    <div className="p-1.5 rounded-lg text-neutral-400 group-hover:text-blue-600 dark:group-hover:text-blue-400 group-hover:bg-blue-50 dark:group-hover:bg-blue-950/40 transition-colors shrink-0">
                      <ExternalLink size={16} />
                    </div>
                  </div>

                  {/* 회사명 */}
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-neutral-500 dark:text-neutral-400 truncate mb-1">
                    <Building2 size={13} className="shrink-0 text-neutral-400" />
                    <span className="truncate" title={job.company}>{job.company}</span>
                  </div>

                  {/* 채용제목 */}
                  <h4 
                    className="text-base font-bold text-neutral-900 dark:text-white line-clamp-2 mb-3 leading-snug group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors"
                    title={job.title}
                  >
                    {job.title}
                  </h4>
                </div>

                {/* 본문 메타 정보: 직종 / 근무지역 / 급여 */}
                <div className="space-y-2 pt-3 border-t border-neutral-100 dark:border-neutral-800/80">
                  {/* 직종 */}
                  <div className="flex items-center gap-2 text-xs text-neutral-600 dark:text-neutral-300">
                    <Briefcase size={14} className="text-neutral-400 shrink-0" />
                    <span className="truncate" title={job.occupation || '제조·생산·기술'}>
                      {job.occupation || '제조·생산·기술'}
                    </span>
                  </div>

                  {/* 근무지역 */}
                  <div className="flex items-center gap-2 text-xs text-neutral-600 dark:text-neutral-300">
                    <MapPin size={14} className="text-neutral-400 shrink-0" />
                    <span className="truncate" title={job.location || '지역 정보 없음'}>
                      {job.location || '지역 정보 없음'}
                    </span>
                  </div>

                  {/* 급여 */}
                  <div className="flex items-center gap-2 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                    <Banknote size={14} className="shrink-0" />
                    <span className="truncate" title={job.salary || '회사내규에 따름'}>
                      {job.salary || '회사내규에 따름'}
                    </span>
                  </div>
                </div>

                {/* 하단 푸터: 등록일 & 마감일 */}
                <div className="mt-3.5 pt-2.5 border-t border-neutral-100 dark:border-neutral-800/80 flex items-center justify-between text-[11px] text-neutral-400 dark:text-neutral-500">
                  <div className="flex items-center gap-1 truncate">
                    <Clock size={11} className="shrink-0" />
                    <span>등록 {job.regDate || '-'}</span>
                  </div>
                  <div className="flex items-center gap-1 font-medium text-neutral-600 dark:text-neutral-400 shrink-0">
                    <CalendarDays size={11} className="shrink-0" />
                    <span>마감 {job.closeDate || '채용시까지'}</span>
                  </div>
                </div>
              </motion.a>
            );
          })}
        </div>
      )}
    </div>
  );
}
