import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Briefcase, 
  ExternalLink, 
  RefreshCw, 
  Loader2, 
  MapPin, 
  Banknote, 
  Clock, 
  Plus, 
  Search, 
  ChevronDown, 
  X, 
  Check, 
  Heart, 
  Download, 
  Building2, 
  Share2, 
  CheckCircle2 
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { cn } from '../lib/utils';
import axios from 'axios';
import { collection, getDocs, doc, setDoc, deleteDoc, addDoc, query, orderBy, where } from 'firebase/firestore';
import { db, auth } from '../firebase';
import { onAuthStateChanged } from 'firebase/auth';
import { Work24Job, SNSPost } from '../types';
import { getInitialFallbackJobs, parseRawJobItem } from '../utils/jobDataHelper';

export interface UnifiedJobCard {
  id: string;
  type: 'direct' | 'sns' | 'work24';
  company: string;
  title: string;
  occupation?: string;
  location?: string;
  salary?: string;
  regDate?: string;
  closeDate?: string;
  wantedAuthNo?: string;
  url?: string;
  link?: string;
  source: string;
  tags?: string[];
  content?: string;
  channel?: 'blog' | 'youtube' | 'instagram';
  author?: string;
}

const JOB_CATEGORIES = [
  "전체", "전기·전자·정보통신", "화학·환경·섬유·의복·식품가공", 
  "인쇄·목재·공예 및 제조 단순", "기계·금속·재료", "사무/총무", "기타"
];

const LOCATIONS = [
  "전체", "서울", "경기", "인천", "강원", "충남", "충북", "대전", 
  "경북", "경남", "대구", "부산", "울산", "전북", "전남", "광주", "제주"
];

export default function ImmigrationTasksJobs() {
  const [activeTab, setActiveTab] = useState<'all' | 'sites' | 'registered' | 'favorites'>('all');
  const [favorites, setFavorites] = useState<UnifiedJobCard[]>([]);
  
  // Data sources with instant fallback initialization
  const [directJobs, setDirectJobs] = useState<UnifiedJobCard[]>([]);
  const [snsJobs, setSnsJobs] = useState<UnifiedJobCard[]>([]);
  const [work24Jobs, setWork24Jobs] = useState<UnifiedJobCard[]>(() => {
    return getInitialFallbackJobs().map(item => ({
      ...item,
      type: 'work24' as const
    }));
  });
  
  // Work24 pagination & display count (20 items at a time)
  const [visibleWork24Count, setVisibleWork24Count] = useState<number>(20);
  const [hasMoreServerWork24, setHasMoreServerWork24] = useState<boolean>(true);
  const [isLoadingMoreWork24, setIsLoadingMoreWork24] = useState<boolean>(false);
  
  // Loading & sync status
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fetchedAt, setFetchedAt] = useState<Date | null>(() => new Date());

  // Filters & Search
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedJobCategories, setSelectedJobCategories] = useState<string[]>([]);
  const [selectedLocations, setSelectedLocations] = useState<string[]>([]);
  const [sortBy, setSortBy] = useState<'recent' | 'deadline' | 'company'>('recent');
  const [openDropdown, setOpenDropdown] = useState<'job' | 'location' | 'sort' | null>(null);

  // Direct Registration Modal
  const [showAddModal, setShowAddModal] = useState(false);
  const [isSubmittingDirect, setIsSubmittingDirect] = useState(false);
  const [newJobForm, setNewJobForm] = useState({
    company: '',
    title: '',
    occupation: '기계·금속·재료',
    location: '',
    salary: '',
    contact: '',
    link: '',
    description: ''
  });

  // Excel download state
  const [downloadingExcel, setDownloadingExcel] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState(0);

  // IntersectionObserver sentinel ref
  const observerSentinelRef = useRef<HTMLDivElement | null>(null);

  // Load User Favorites
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (user) {
        const favsRef = collection(db, 'users', user.uid, 'jobFavorites');
        try {
          const snapshot = await getDocs(favsRef);
          const favs: UnifiedJobCard[] = [];
          snapshot.forEach(docSnap => {
            favs.push(docSnap.data() as UnifiedJobCard);
          });
          setFavorites(favs);
        } catch (err) {
          console.error("Error fetching favorites:", err);
        }
      } else {
        setFavorites([]);
      }
    });

    return () => unsubscribe();
  }, []);

  // Toggle Favorite
  const toggleFavorite = async (job: UnifiedJobCard, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    
    const user = auth.currentUser;
    if (!user) {
      alert("로그인이 필요합니다.");
      return;
    }

    const isFav = favorites.some(f => f.id === job.id);
    const safeDocId = btoa(encodeURIComponent(job.id)).replace(/[/+=]/g, '_');
    const docRef = doc(db, 'users', user.uid, 'jobFavorites', safeDocId);

    try {
      if (isFav) {
        setFavorites(prev => prev.filter(f => f.id !== job.id));
        await deleteDoc(docRef);
      } else {
        setFavorites(prev => [...prev, job]);
        await setDoc(docRef, job);
      }
    } catch (err) {
      console.error("Error toggling favorite:", err);
      alert("찜 처리 중 오류가 발생했습니다.");
    }
  };

  // 1. Fetch Priority 1: Directly Registered Companies / Jobs (Firestore `jobs`)
  const fetchDirectJobs = useCallback(async () => {
    try {
      const q = query(collection(db, 'jobs'), orderBy('createdAt', 'desc'));
      const snapshot = await getDocs(q);
      const list: UnifiedJobCard[] = [];
      snapshot.forEach(docSnap => {
        const data = docSnap.data();
        if (data.source !== 'work24') {
          list.push({
            id: `direct_${docSnap.id}`,
            type: 'direct',
            company: data.company || data.companyName || '직접등록 구인처',
            title: data.title || data.jobTitle || '채용공고',
            occupation: data.occupation || data.jobRole || '기타',
            location: data.location || data.address || '',
            salary: data.salary || '협의',
            regDate: data.createdAt ? data.createdAt.substring(0, 10) : '',
            closeDate: data.closeDate || '채용시까지',
            url: data.link || data.url || '',
            link: data.link || data.url || '',
            source: 'direct',
            tags: data.tags || ['직접등록', '구인회사'],
            content: data.description || data.content || '',
            author: data.createdByName || ''
          });
        }
      });
      setDirectJobs(list);
    } catch (e) {
      console.warn("Could not fetch direct jobs from Firestore:", e);
    }
  }, []);

  // 2. Fetch Priority 2: SNS Directly Registered Posts (Firestore `sns_posts`)
  const fetchSnsPosts = useCallback(async () => {
    try {
      const q = query(collection(db, 'sns_posts'), orderBy('uploadDate', 'desc'));
      const snapshot = await getDocs(q);
      const list: UnifiedJobCard[] = [];
      snapshot.forEach(docSnap => {
        const data = docSnap.data() as SNSPost;
        list.push({
          id: `sns_${docSnap.id}`,
          type: 'sns',
          company: data.createdByName ? `${data.createdByName} (SNS)` : 'SNS 등록 공고',
          title: data.title || 'SNS 등록 채용 정보',
          occupation: 'SNS 홍보/채용',
          location: '온라인/전국',
          regDate: data.uploadDate ? data.uploadDate.substring(0, 10) : '',
          closeDate: '상시',
          url: '',
          link: '',
          source: 'sns',
          channel: data.channel,
          content: data.content || '',
          author: data.createdByName || '',
          tags: ['SNS직접등록', data.channel === 'blog' ? '블로그' : data.channel === 'youtube' ? '유튜브' : '인스타그램']
        });
      });
      setSnsJobs(list);
    } catch (e) {
      console.warn("Could not fetch SNS posts:", e);
    }
  }, []);

  // 3. Fetch Priority 3: Work24 Jobs (`/api/recruitment/work24` with Firestore fallback)
  const fetchWork24Jobs = useCallback(async (forceRefresh: boolean = false) => {
    let rawList: any[] | null = null;
    let apiError: any = null;

    // 1차: 서버 API 호출 시도
    try {
      let headers: Record<string, string> = {};
      if (forceRefresh) {
        const currentUser = auth.currentUser;
        if (currentUser) {
          const token = await currentUser.getIdToken(true);
          headers['Authorization'] = `Bearer ${token}`;
        }
      }

      const res = await axios.get('/api/recruitment/work24', {
        params: { force: forceRefresh ? 'true' : undefined, limit: 100 },
        headers,
        timeout: 6000
      });

      if (res.data && Array.isArray(res.data.jobs)) {
        rawList = res.data.jobs;
      }
    } catch (e: any) {
      apiError = e;
      console.warn("[Work24] Server API fetch failed (Vercel serverless or network), attempting Firestore direct query fallback...", e?.message);
    }

    // 2차: API 실패 시 Firestore 직접 조회 (work24_jobs 및 jobs site=='work24')
    if (rawList === null) {
      let firestoreError: any = null;
      let fsJobs: any[] = [];

      try {
        // (1) work24_jobs 컬렉션 조회
        const snap = await getDocs(collection(db, 'work24_jobs'));
        if (!snap.empty) {
          fsJobs = snap.docs.map(d => ({ id: d.id, ...d.data() }));
        }

        // (2) work24_jobs가 비어있다면 jobs 컬렉션의 site == 'work24' 쿼리
        if (fsJobs.length === 0) {
          try {
            const qSite = query(collection(db, 'jobs'), where('site', '==', 'work24'));
            const snapSite = await getDocs(qSite);
            if (!snapSite.empty) {
              fsJobs = snapSite.docs.map(d => ({ id: d.id, ...d.data() }));
            }
          } catch (siteErr) {
            console.warn("[Work24] jobs collection site==work24 query error:", siteErr);
          }
        }

        // 등록일 기준 정렬
        fsJobs.sort((a, b) => (b.regDate || b.createdAt || '').localeCompare(a.regDate || a.createdAt || ''));
        rawList = fsJobs;
      } catch (fsErr: any) {
        firestoreError = fsErr;
        console.error("[Work24] Firestore direct query failed:", fsErr);
      }

      // API와 Firestore 둘 다 에러 발생 시
      if (firestoreError && rawList === null) {
        throw new Error("고용24 채용정보를 불러오는 중 오류가 발생했습니다.");
      }
    }

    if (rawList !== null) {
      const seen = new Set<string>();
      const formatted: UnifiedJobCard[] = [];
      
      for (let i = 0; i < rawList.length; i++) {
        const item = rawList[i];
        const parsed = parseRawJobItem(item, i);
        const dedupeKey = `${parsed.company}_${parsed.title}`.toLowerCase().replace(/\s+/g, '');
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);

        formatted.push({
          ...parsed,
          type: 'work24'
        });
      }

      setWork24Jobs(formatted);
      setFetchedAt(new Date());
      setHasMoreServerWork24(false);
    }
  }, []);

  // Initial master fetch
  const loadAllData = useCallback(async (forceRefresh: boolean = false) => {
    setLoading(true);
    setError(null);
    try {
      await Promise.allSettled([
        fetchDirectJobs(),
        fetchSnsPosts(),
        fetchWork24Jobs(forceRefresh)
      ]);
      setVisibleWork24Count(20);
    } catch (err) {
      console.error("Error loading jobs data:", err);
      setError("채용정보를 불러오는 데 실패했습니다.");
    } finally {
      setLoading(false);
    }
  }, [fetchDirectJobs, fetchSnsPosts, fetchWork24Jobs]);

  useEffect(() => {
    loadAllData(false);
  }, [loadAllData]);

  // Handle Create Direct Job
  const handleCreateDirectJob = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newJobForm.company || !newJobForm.title) {
      alert("회사명과 채용제목은 필수 항목입니다.");
      return;
    }

    setIsSubmittingDirect(true);
    try {
      const user = auth.currentUser;
      const docData = {
        company: newJobForm.company,
        title: newJobForm.title,
        occupation: newJobForm.occupation,
        location: newJobForm.location,
        salary: newJobForm.salary,
        contact: newJobForm.contact,
        link: newJobForm.link,
        description: newJobForm.description,
        source: 'direct',
        tags: ['직접등록', newJobForm.occupation || '구인회사'],
        createdAt: new Date().toISOString(),
        createdById: user?.uid || '',
        createdByName: user?.displayName || '관리자'
      };

      await addDoc(collection(db, 'jobs'), docData);
      setShowAddModal(false);
      setNewJobForm({
        company: '',
        title: '',
        occupation: '기계·금속·재료',
        location: '',
        salary: '',
        contact: '',
        link: '',
        description: ''
      });
      await fetchDirectJobs();
      alert("구인회사가 성공적으로 등록되었습니다.");
    } catch (err) {
      console.error("Error creating direct job:", err);
      alert("구인회사 등록 중 오류가 발생했습니다.");
    } finally {
      setIsSubmittingDirect(false);
    }
  };

  // Close dropdowns on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (openDropdown && !(e.target as Element).closest('.filter-dropdown-container')) {
        setOpenDropdown(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [openDropdown]);

  // Filtering logic
  const filterItem = useCallback((item: UnifiedJobCard): boolean => {
    // 1. Search Query
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      const match = 
        (item.company && item.company.toLowerCase().includes(q)) ||
        (item.title && item.title.toLowerCase().includes(q)) ||
        (item.occupation && item.occupation.toLowerCase().includes(q)) ||
        (item.location && item.location.toLowerCase().includes(q)) ||
        (item.content && item.content.toLowerCase().includes(q)) ||
        (item.tags && item.tags.some(t => t.toLowerCase().includes(q)));
      
      if (!match) return false;
    }

    // 2. Job Category
    if (selectedJobCategories.length > 0) {
      const matchesCategory = selectedJobCategories.some(cat => {
        const keyword = cat.split('/')[0].split('·')[0];
        return (item.occupation && item.occupation.includes(keyword)) ||
               (item.title && item.title.includes(keyword)) ||
               (item.tags && item.tags.some(t => t.includes(keyword)));
      });
      if (!matchesCategory) return false;
    }

    // 3. Location
    if (selectedLocations.length > 0) {
      const matchesLoc = selectedLocations.some(loc => 
        (item.location && item.location.includes(loc)) ||
        (item.company && item.company.includes(loc)) ||
        (item.title && item.title.includes(loc))
      );
      if (!matchesLoc) return false;
    }

    return true;
  }, [searchQuery, selectedJobCategories, selectedLocations]);

  // Sorting helper
  const sortList = useCallback((list: UnifiedJobCard[]) => {
    const copy = [...list];
    if (sortBy === 'company') {
      return copy.sort((a, b) => a.company.localeCompare(b.company, 'ko'));
    }
    if (sortBy === 'deadline') {
      return copy.sort((a, b) => {
        const dA = a.closeDate || '9999-99-99';
        const dB = b.closeDate || '9999-99-99';
        return dA.localeCompare(dB);
      });
    }
    // Default: recent (등록일순)
    return copy.sort((a, b) => {
      const rA = a.regDate || '';
      const rB = b.regDate || '';
      return rB.localeCompare(rA);
    });
  }, [sortBy]);

  // Filtered & Sorted sub-lists
  const filteredDirectJobs = useMemo(() => sortList(directJobs.filter(filterItem)), [directJobs, filterItem, sortList]);
  const filteredSnsJobs = useMemo(() => sortList(snsJobs.filter(filterItem)), [snsJobs, filterItem, sortList]);
  const filteredWork24Jobs = useMemo(() => sortList(work24Jobs.filter(filterItem)), [work24Jobs, filterItem, sortList]);

  // Sliced Work24 jobs according to visible count (20 at a time)
  const displayedWork24Jobs = useMemo(() => {
    return filteredWork24Jobs.slice(0, visibleWork24Count);
  }, [filteredWork24Jobs, visibleWork24Count]);

  // Combined All Jobs for "전체" tab in strict priority order:
  // 1. 직접 등록한 구인회사 -> 2. SNS 직접 등록 정보 -> 3. 고용24 채용정보
  const combinedAllJobs = useMemo(() => {
    // Strictly deduplicate by id
    const seenIds = new Set<string>();
    const result: UnifiedJobCard[] = [];

    // Priority 1: 직접 등록 구인회사
    for (const j of filteredDirectJobs) {
      if (!seenIds.has(j.id)) {
        seenIds.add(j.id);
        result.push(j);
      }
    }

    // Priority 2: SNS 직접 등록 정보
    for (const j of filteredSnsJobs) {
      if (!seenIds.has(j.id)) {
        seenIds.add(j.id);
        result.push(j);
      }
    }

    // Priority 3: 고용24 채용정보 (20 items sliced)
    for (const j of displayedWork24Jobs) {
      if (!seenIds.has(j.id)) {
        seenIds.add(j.id);
        result.push(j);
      }
    }

    return result;
  }, [filteredDirectJobs, filteredSnsJobs, displayedWork24Jobs]);

  // Filtered registered jobs (Direct + SNS jobs directly registered)
  const filteredRegisteredJobs = useMemo(() => {
    const seenIds = new Set<string>();
    const result: UnifiedJobCard[] = [];
    for (const j of filteredDirectJobs) {
      if (!seenIds.has(j.id)) {
        seenIds.add(j.id);
        result.push(j);
      }
    }
    for (const j of filteredSnsJobs) {
      if (!seenIds.has(j.id)) {
        seenIds.add(j.id);
        result.push(j);
      }
    }
    return result;
  }, [filteredDirectJobs, filteredSnsJobs]);

  // Filtered favorites list
  const filteredFavorites = useMemo(() => {
    return sortList(favorites.filter(filterItem));
  }, [favorites, filterItem, sortList]);

  // Active displayed jobs based on selected tab
  const currentDisplayedJobs = useMemo(() => {
    if (activeTab === 'favorites') return filteredFavorites;
    if (activeTab === 'registered') return filteredRegisteredJobs;
    if (activeTab === 'sites') return displayedWork24Jobs;
    return combinedAllJobs;
  }, [activeTab, filteredFavorites, filteredRegisteredJobs, displayedWork24Jobs, combinedAllJobs]);

  // Determine if there are more Work24 items to display or fetch
  const hasMoreToDisplay = visibleWork24Count < filteredWork24Jobs.length || hasMoreServerWork24;

  // IntersectionObserver callback for Infinite Scroll
  const handleObserver = useCallback((entries: IntersectionObserverEntry[]) => {
    const target = entries[0];
    if (target.isIntersecting && !isLoadingMoreWork24) {
      // If we have more items already loaded in client memory
      if (visibleWork24Count < filteredWork24Jobs.length) {
        setVisibleWork24Count(prev => Math.min(prev + 20, filteredWork24Jobs.length));
      } else if (hasMoreServerWork24) {
        // Only if all stored/cached jobs have been displayed, request server for next page
        setIsLoadingMoreWork24(true);
        fetchWork24Jobs(false).finally(() => {
          setIsLoadingMoreWork24(false);
        });
      }
    }
  }, [visibleWork24Count, filteredWork24Jobs.length, hasMoreServerWork24, isLoadingMoreWork24, fetchWork24Jobs]);

  useEffect(() => {
    const element = observerSentinelRef.current;
    if (!element) return;

    const observer = new IntersectionObserver(handleObserver, {
      root: null,
      rootMargin: '120px',
      threshold: 0.1
    });

    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [handleObserver, activeTab]);

  // Excel Download
  const downloadExcel = async () => {
    if (downloadingExcel) return;
    setDownloadingExcel(true);
    setDownloadProgress(0);

    const listToDownload = activeTab === 'favorites' 
      ? filteredFavorites 
      : activeTab === 'registered' 
        ? filteredRegisteredJobs 
        : activeTab === 'sites'
          ? filteredWork24Jobs
          : combinedAllJobs;

    try {
      const data = listToDownload.map((job, idx) => {
        setDownloadProgress(Math.round(((idx + 1) / listToDownload.length) * 100));
        return {
          "우선순위/구분": job.type === 'direct' ? '1. 직접등록 구인회사' : job.type === 'sns' ? '2. SNS 직접등록 정보' : '3. 고용24 채용정보',
          "업체명": job.company,
          "채용제목": job.title,
          "직종": job.occupation || "-",
          "지역": job.location || "-",
          "급여": job.salary || "-",
          "등록일": job.regDate || "-",
          "마감일": job.closeDate || "-",
          "채용링크": job.url || job.link || "-",
          "공고번호": job.wantedAuthNo || "-",
          "상세내용": job.content || "-"
        };
      });

      const worksheet = XLSX.utils.json_to_sheet(data);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "채용정보_통합");
      const dateStr = new Date().toISOString().substring(0, 10).replace(/-/g, '');
      XLSX.writeFile(workbook, `채용정보_${activeTab}_${dateStr}.xlsx`);
    } catch (err) {
      console.error("Excel export error:", err);
      alert("엑셀 다운로드 중 오류가 발생했습니다.");
    } finally {
      setDownloadingExcel(false);
      setDownloadProgress(0);
    }
  };

  const formatDate = (date: Date) => {
    const yyyy = date.getFullYear();
    const MM = String(date.getMonth() + 1).padStart(2, '0');
    const dd = String(date.getDate()).padStart(2, '0');
    const HH = String(date.getHours()).padStart(2, '0');
    const mm = String(date.getMinutes()).padStart(2, '0');
    return `${yyyy}.${MM}.${dd} ${HH}:${mm}`;
  };

  const toggleCategory = (category: string) => {
    if (category === "전체") {
      setSelectedJobCategories([]);
      setOpenDropdown(null);
      return;
    }
    setSelectedJobCategories(prev => 
      prev.includes(category) ? prev.filter(c => c !== category) : [...prev, category]
    );
  };

  const toggleLocation = (loc: string) => {
    if (loc === "전체") {
      setSelectedLocations([]);
      setOpenDropdown(null);
      return;
    }
    setSelectedLocations(prev => 
      prev.includes(loc) ? prev.filter(l => l !== loc) : [...prev, loc]
    );
  };

  const getDropdownLabel = (items: string[]) => {
    if (items.length === 0) return "전체";
    if (items.length === 1) return items[0];
    return `${items[0]} 외 ${items.length - 1}`;
  };

  // Helper to render individual card based on type
  const renderJobCard = (job: UnifiedJobCard, idx: number) => {
    const isFav = favorites.some(f => f.id === job.id);
    const hasExternalLink = Boolean(job.url || job.link);

    return (
      <motion.div
        key={job.id}
        initial={{ opacity: 0, y: 15 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: (idx % 12) * 0.03 }}
        className={cn(
          "group relative flex flex-col bg-white dark:bg-neutral-900 border rounded-2xl p-5 transition-all duration-300",
          "hover:-translate-y-1.5 hover:shadow-xl hover:shadow-blue-500/10",
          hasExternalLink ? "cursor-pointer hover:border-blue-500" : "hover:border-neutral-300 dark:hover:border-neutral-700",
          job.type === 'direct' 
            ? "border-emerald-200 dark:border-emerald-900/60 bg-gradient-to-b from-emerald-50/20 to-transparent dark:from-emerald-950/10" 
            : job.type === 'sns' 
              ? "border-purple-200 dark:border-purple-900/60 bg-gradient-to-b from-purple-50/20 to-transparent dark:from-purple-950/10" 
              : "border-neutral-200 dark:border-neutral-800"
        )}
        onClick={() => {
          if (hasExternalLink) {
            window.open(job.url || job.link, '_blank', 'noopener,noreferrer');
          }
        }}
      >
        {/* Top Badges & Favorite Button */}
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-1.5 flex-wrap">
            {job.type === 'direct' && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-100 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-300 text-xs font-bold rounded-lg border border-emerald-300 dark:border-emerald-700">
                <CheckCircle2 size={12} className="text-emerald-600 dark:text-emerald-400" />
                직접 등록 구인처
              </span>
            )}
            {job.type === 'sns' && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-purple-100 dark:bg-purple-900/50 text-purple-800 dark:text-purple-300 text-xs font-bold rounded-lg border border-purple-300 dark:border-purple-700">
                <Share2 size={12} className="text-purple-600 dark:text-purple-400" />
                SNS 직접 등록
              </span>
            )}
            {job.type === 'work24' && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-blue-100 dark:bg-blue-900/50 text-blue-800 dark:text-blue-300 text-xs font-bold rounded-lg border border-blue-300 dark:border-blue-700">
                <Briefcase size={12} className="text-blue-600 dark:text-blue-400" />
                고용24
              </span>
            )}

            {job.channel && (
              <span className="text-[11px] px-2 py-0.5 bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 rounded-md font-medium">
                {job.channel === 'blog' ? '네이버 블로그' : job.channel === 'youtube' ? '유튜브' : '인스타그램'}
              </span>
            )}

            {job.closeDate && job.type === 'work24' && (
              <span className={cn(
                "text-[11px] px-2 py-0.5 rounded-md font-semibold",
                job.closeDate.includes('채용시') || job.closeDate.includes('상시')
                  ? "bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300"
                  : "bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300"
              )}>
                {job.closeDate}
              </span>
            )}
          </div>

          <button
            onClick={(e) => toggleFavorite(job, e)}
            className="p-1.5 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors text-neutral-400 hover:text-pink-500"
            title="관심 채용정보 저장"
          >
            <Heart 
              size={18} 
              className={isFav ? "fill-pink-500 text-pink-500" : "text-neutral-400 hover:text-pink-500"} 
            />
          </button>
        </div>

        {/* Company Name */}
        <div className="flex items-center gap-1.5 text-sm font-bold text-neutral-800 dark:text-neutral-200 mb-1.5">
          <Building2 size={15} className="text-blue-600 dark:text-blue-400 shrink-0" />
          <span className="truncate">{job.company}</span>
        </div>

        {/* Job Title */}
        <h3 className="text-base font-bold text-neutral-900 dark:text-white line-clamp-2 mb-3 leading-snug group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
          {job.title}
        </h3>

        {/* Content Preview for SNS / Direct jobs */}
        {job.content && (
          <p className="text-xs text-neutral-500 dark:text-neutral-400 line-clamp-2 mb-3 bg-neutral-50 dark:bg-neutral-800/40 p-2 rounded-lg">
            {job.content}
          </p>
        )}

        {/* Meta Info: Occupation, Location, Salary */}
        <div className="mt-auto pt-3 border-t border-neutral-100 dark:border-neutral-800 space-y-2 text-xs text-neutral-600 dark:text-neutral-400">
          {job.occupation && (
            <div className="flex items-center gap-1.5 truncate">
              <span className="w-1.5 h-1.5 rounded-full bg-blue-500 shrink-0"></span>
              <span className="font-medium text-neutral-700 dark:text-neutral-300 truncate">직종:</span>
              <span className="truncate">{job.occupation}</span>
            </div>
          )}

          {job.location && (
            <div className="flex items-center gap-1.5 truncate">
              <MapPin size={13} className="text-neutral-400 shrink-0" />
              <span className="truncate">{job.location}</span>
            </div>
          )}

          {job.salary && (
            <div className="flex items-center gap-1.5 truncate font-medium text-blue-700 dark:text-blue-300">
              <Banknote size={13} className="shrink-0" />
              <span className="truncate">{job.salary}</span>
            </div>
          )}

          {/* Dates & Link indicator */}
          <div className="flex items-center justify-between pt-1 text-[11px] text-neutral-400">
            <div className="flex items-center gap-1">
              <Clock size={11} />
              <span>등록: {job.regDate || '최근'}</span>
            </div>

            {hasExternalLink && (
              <span className="flex items-center gap-0.5 text-blue-600 dark:text-blue-400 font-semibold group-hover:underline">
                상세보기
                <ExternalLink size={11} />
              </span>
            )}
          </div>
        </div>
      </motion.div>
    );
  };

  return (
    <>
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-4">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 rounded-2xl">
              <Briefcase size={24} />
            </div>
            <div>
              <h2 className="text-2xl font-bold dark:text-white flex items-center gap-3">
                {activeTab === 'sites' 
                  ? '고용24 채용정보' 
                  : activeTab === 'registered'
                    ? '등록 구인회사'
                    : activeTab === 'favorites' 
                      ? '관심 채용정보' 
                      : '채용정보'}
                {fetchedAt && (
                  <span className="text-xs font-normal text-neutral-400 dark:text-neutral-500 mt-1">
                    {formatDate(fetchedAt)}
                  </span>
                )}
              </h2>
              <p className="text-sm text-neutral-500 dark:text-neutral-400">
                {activeTab === 'sites' 
                  ? '고용24에서 수집된 채용공고를 확인하세요.' 
                  : activeTab === 'registered'
                    ? '직접 등록한 구인회사 및 SNS 등록 채용 정보를 한곳에서 관리합니다.'
                    : activeTab === 'favorites' 
                      ? '찜한 채용정보 목록입니다.' 
                      : '직접 등록 구인회사, SNS 등록 정보, 고용24 채용정보를 통합 제공합니다.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* 1. 새로고침 아이콘 */}
            <button
              onClick={() => loadAllData(true)}
              disabled={loading}
              title="새로고침"
              aria-label="새로고침"
              className="flex items-center justify-center p-2.5 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl hover:bg-neutral-50 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-200 transition-colors disabled:opacity-50 cursor-pointer shadow-sm"
            >
              <RefreshCw size={18} className={loading ? "animate-spin text-blue-500" : ""} />
            </button>

            {/* 2. 구인회사 직접 등록 아이콘 */}
            {(activeTab === 'all' || activeTab === 'registered') && (
              <button
                onClick={() => setShowAddModal(true)}
                title="구인회사 직접 등록"
                aria-label="구인회사 직접 등록"
                className="flex items-center justify-center p-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl transition-all shadow-sm shadow-blue-500/20 cursor-pointer"
              >
                <Plus size={18} />
              </button>
            )}

            {/* 3. 엑셀 내려받기 아이콘 */}
            <button
              onClick={downloadExcel}
              disabled={downloadingExcel}
              title="엑셀 다운로드"
              aria-label="엑셀 다운로드"
              className="relative flex items-center justify-center p-2.5 bg-green-50 dark:bg-green-900/30 text-green-600 dark:text-green-400 border border-green-200 dark:border-green-800 rounded-xl hover:bg-green-100 dark:hover:bg-green-900/50 transition-colors disabled:opacity-50 overflow-hidden cursor-pointer"
            >
              {downloadingExcel ? (
                <span className="text-xs font-bold w-5 text-center">{downloadProgress}%</span>
              ) : (
                <Download size={18} />
              )}
              {downloadingExcel && (
                <div 
                  className="absolute bottom-0 left-0 h-1 bg-green-500 transition-all duration-300"
                  style={{ width: `${downloadProgress}%` }}
                />
              )}
            </button>
          </div>
        </div>

        {/* Tab Selector */}
        <div className="flex items-center space-x-1 p-1 bg-neutral-100 dark:bg-neutral-800 rounded-xl mb-4 max-w-max">
          <button
            onClick={() => setActiveTab('all')}
            className={cn(
              "px-6 py-2 text-sm font-bold rounded-lg transition-all cursor-pointer",
              activeTab === 'all' 
                ? "bg-white dark:bg-neutral-900 text-blue-600 dark:text-blue-400 shadow-sm" 
                : "text-neutral-500 hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-300"
            )}
          >
            전체
          </button>
          <div className="w-px h-4 bg-neutral-300 dark:bg-neutral-600 mx-1"></div>
          <button
            onClick={() => setActiveTab('sites')}
            className={cn(
              "px-6 py-2 text-sm font-bold rounded-lg transition-all cursor-pointer",
              activeTab === 'sites' 
                ? "bg-white dark:bg-neutral-900 text-blue-600 dark:text-blue-400 shadow-sm" 
                : "text-neutral-500 hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-300"
            )}
          >
            채용사이트
          </button>
          <div className="w-px h-4 bg-neutral-300 dark:bg-neutral-600 mx-1"></div>
          <button
            onClick={() => setActiveTab('registered')}
            className={cn(
              "px-6 py-2 text-sm font-bold rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer",
              activeTab === 'registered' 
                ? "bg-white dark:bg-neutral-900 text-blue-600 dark:text-blue-400 shadow-sm" 
                : "text-neutral-500 hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-300"
            )}
          >
            <span>등록회사</span>
            {directJobs.length + snsJobs.length > 0 && (
              <span className={cn(
                "text-xs px-1.5 py-0.2 rounded-full font-bold",
                activeTab === 'registered'
                  ? "bg-blue-100 dark:bg-blue-900/50 text-blue-600 dark:text-blue-300"
                  : "bg-neutral-200 dark:bg-neutral-700 text-neutral-600 dark:text-neutral-400"
              )}>
                {directJobs.length + snsJobs.length}
              </span>
            )}
          </button>
          <div className="w-px h-4 bg-neutral-300 dark:bg-neutral-600 mx-1"></div>
          <button
            onClick={() => setActiveTab('favorites')}
            className={cn(
              "px-4 py-2 text-sm font-bold rounded-lg transition-all flex items-center justify-center gap-1.5 cursor-pointer",
              activeTab === 'favorites' 
                ? "bg-white dark:bg-neutral-900 text-pink-500 shadow-sm" 
                : "text-neutral-500 hover:text-pink-500 dark:text-neutral-400 dark:hover:text-pink-400"
            )}
          >
            <Heart size={18} className={activeTab === 'favorites' ? "fill-pink-500" : ""} />
            {favorites.length > 0 && (
              <span className="text-xs bg-pink-100 dark:bg-pink-900/50 text-pink-600 dark:text-pink-300 px-1.5 py-0.2 rounded-full font-bold">
                {favorites.length}
              </span>
            )}
          </button>
        </div>

        {/* Filter & Search Controls */}
        <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl p-3 flex flex-col gap-3 relative z-20 filter-dropdown-container">
              <div className="flex flex-wrap items-center gap-2">
                {/* Sort Dropdown */}
                <div className="relative">
                  <button 
                    onClick={() => setOpenDropdown(openDropdown === 'sort' ? null : 'sort')}
                    className="flex items-center gap-2 px-4 py-2.5 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-700 transition-colors text-sm min-w-[120px] justify-between"
                  >
                    <span className="text-neutral-500 dark:text-neutral-400">정렬</span>
                    <span className="font-bold text-neutral-900 dark:text-white">
                      {sortBy === 'recent' ? '등록일순' : sortBy === 'deadline' ? '마감일순' : '회사명순'}
                    </span>
                    <ChevronDown size={14} className="text-neutral-400" />
                  </button>
                  <AnimatePresence>
                    {openDropdown === 'sort' && (
                      <motion.div 
                        initial={{ opacity: 0, y: 5 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: 5 }}
                        transition={{ duration: 0.15 }}
                        className="absolute top-full left-0 mt-2 w-48 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl shadow-lg overflow-hidden flex flex-col z-50"
                      >
                        <div className="w-full p-1">
                          <button
                            onClick={() => { setSortBy('recent'); setOpenDropdown(null); }}
                            className={cn(
                              "w-full flex items-center justify-between px-4 py-2.5 text-sm rounded-lg transition-colors",
                              sortBy === 'recent' ? "text-blue-600 font-bold bg-blue-50 dark:bg-blue-900/20" : "text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                            )}
                          >
                            등록일순
                            {sortBy === 'recent' && <Check size={16} />}
                          </button>
                          <button
                            onClick={() => { setSortBy('deadline'); setOpenDropdown(null); }}
                            className={cn(
                              "w-full flex items-center justify-between px-4 py-2.5 text-sm rounded-lg transition-colors",
                              sortBy === 'deadline' ? "text-blue-600 font-bold bg-blue-50 dark:bg-blue-900/20" : "text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                            )}
                          >
                            마감일순
                            {sortBy === 'deadline' && <Check size={16} />}
                          </button>
                          <button
                            onClick={() => { setSortBy('company'); setOpenDropdown(null); }}
                            className={cn(
                              "w-full flex items-center justify-between px-4 py-2.5 text-sm rounded-lg transition-colors",
                              sortBy === 'company' ? "text-blue-600 font-bold bg-blue-50 dark:bg-blue-900/20" : "text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                            )}
                          >
                            회사명순
                            {sortBy === 'company' && <Check size={16} />}
                          </button>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                {/* Job Category Dropdown */}
                <div className="relative">
                  <button 
                    onClick={() => setOpenDropdown(openDropdown === 'job' ? null : 'job')}
                    className="flex items-center gap-2 px-4 py-2.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-colors text-sm min-w-[120px] justify-between"
                  >
                    <span className="text-neutral-500 dark:text-neutral-400">직종</span>
                    <span className="font-bold text-neutral-900 dark:text-white truncate max-w-[100px]">
                      {getDropdownLabel(selectedJobCategories)}
                    </span>
                    <ChevronDown size={14} className="text-neutral-400" />
                  </button>
                  <AnimatePresence>
                    {openDropdown === 'job' && (
                      <motion.div 
                        initial={{ opacity: 0, y: 5 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: 5 }}
                        transition={{ duration: 0.15 }}
                        className="absolute top-full left-0 mt-2 w-64 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl shadow-lg overflow-hidden flex flex-col z-50"
                      >
                        <div className="w-full max-h-64 overflow-y-auto p-1">
                          {JOB_CATEGORIES.map(category => {
                            const isSelected = category === "전체" 
                              ? selectedJobCategories.length === 0 
                              : selectedJobCategories.includes(category);
                            
                            return (
                              <button
                                key={category}
                                onClick={() => toggleCategory(category)}
                                className={cn(
                                  "w-full flex items-center justify-between px-4 py-2.5 text-sm rounded-lg transition-colors text-left",
                                  isSelected
                                    ? "text-blue-600 dark:text-blue-400 font-bold bg-blue-50 dark:bg-blue-900/20"
                                    : "text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                                )}
                              >
                                <span className="truncate">{category}</span>
                                {isSelected && <Check size={16} className="shrink-0" />}
                              </button>
                            );
                          })}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                {/* Location Dropdown */}
                <div className="relative">
                  <button 
                    onClick={() => setOpenDropdown(openDropdown === 'location' ? null : 'location')}
                    className="flex items-center gap-2 px-4 py-2.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-colors text-sm min-w-[120px] justify-between"
                  >
                    <span className="text-neutral-500 dark:text-neutral-400">근무지</span>
                    <span className="font-bold text-neutral-900 dark:text-white truncate max-w-[80px]">
                      {getDropdownLabel(selectedLocations)}
                    </span>
                    <ChevronDown size={14} className="text-neutral-400" />
                  </button>
                  <AnimatePresence>
                    {openDropdown === 'location' && (
                      <motion.div 
                        initial={{ opacity: 0, y: 5 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: 5 }}
                        transition={{ duration: 0.15 }}
                        className="absolute top-full left-0 mt-2 w-64 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl shadow-lg overflow-hidden flex flex-col z-50"
                      >
                        <div className="w-full max-h-64 overflow-y-auto p-1">
                          {LOCATIONS.map(location => {
                            const isSelected = location === "전체" 
                              ? selectedLocations.length === 0 
                              : selectedLocations.includes(location);
                            
                            return (
                              <button
                                key={location}
                                onClick={() => toggleLocation(location)}
                                className={cn(
                                  "w-full flex items-center justify-between px-4 py-2.5 text-sm rounded-lg transition-colors text-left",
                                  isSelected
                                    ? "text-blue-600 dark:text-blue-400 font-bold bg-blue-50 dark:bg-blue-900/20"
                                    : "text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                                )}
                              >
                                {location}
                                {isSelected && <Check size={16} className="shrink-0" />}
                              </button>
                            );
                          })}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </div>

              {/* Badges row */}
              {(selectedJobCategories.length > 0 || selectedLocations.length > 0) && (
                <div className="flex flex-wrap gap-2 pb-1">
                  {selectedJobCategories.map((cat, cIdx) => (
                    <span key={`cat-${cat}-${cIdx}`} className="inline-flex items-center gap-1 px-3 py-1 bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 rounded-full text-xs font-medium">
                      {cat}
                      <button onClick={() => setSelectedJobCategories(prev => prev.filter(c => c !== cat))} className="hover:text-blue-900 dark:hover:text-blue-100 p-0.5 rounded-full hover:bg-blue-200 dark:hover:bg-blue-800 transition-colors"><X size={12} /></button>
                    </span>
                  ))}
                  {selectedLocations.map((loc, lIdx) => (
                    <span key={`loc-${loc}-${lIdx}`} className="inline-flex items-center gap-1 px-3 py-1 bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 rounded-full text-xs font-medium">
                      {loc}
                      <button onClick={() => setSelectedLocations(prev => prev.filter(l => l !== loc))} className="hover:text-emerald-900 dark:hover:text-emerald-100 p-0.5 rounded-full hover:bg-emerald-200 dark:hover:bg-emerald-800 transition-colors"><X size={12} /></button>
                    </span>
                  ))}
                  <button 
                    onClick={() => { setSelectedJobCategories([]); setSelectedLocations([]); }}
                    className="text-xs text-neutral-500 hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-300 px-2 underline underline-offset-2"
                  >
                    필터 초기화
                  </button>
                </div>
              )}

              {/* Search Bar */}
              <div className="relative w-full">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                  <Search size={16} className="text-neutral-400" />
                </div>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="회사명, 채용제목, 직종, 지역 검색"
                  className="w-full pl-9 pr-10 py-2.5 bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/50 dark:text-white transition-all text-sm"
                />
                {searchQuery && (
                  <button 
                    type="button"
                    onClick={() => setSearchQuery("")}
                    className="absolute inset-y-0 right-0 pr-3 flex items-center"
                  >
                    <div className="bg-neutral-200 dark:bg-neutral-700 rounded-full p-0.5 hover:bg-neutral-300 dark:hover:bg-neutral-600 transition-colors">
                      <X size={12} className="text-neutral-500 dark:text-neutral-300" />
                    </div>
                  </button>
                )}
              </div>
            </div>

            {/* Results Grid */}
            {loading && currentDisplayedJobs.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-24 text-neutral-500">
                <Loader2 size={48} className="animate-spin mb-4 text-blue-500" />
                <p className="font-medium text-neutral-600 dark:text-neutral-300">채용정보를 불러오는 중입니다...</p>
              </div>
            ) : error && currentDisplayedJobs.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-20 text-neutral-500 bg-white dark:bg-neutral-900 rounded-2xl border border-neutral-200 dark:border-neutral-800">
                <Briefcase size={48} className="mb-4 text-neutral-300" />
                <p className="text-lg font-medium text-red-500">{error}</p>
                <button onClick={() => loadAllData(true)} className="mt-4 px-4 py-2 bg-neutral-100 dark:bg-neutral-800 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors text-sm font-semibold cursor-pointer">
                  다시 시도
                </button>
              </div>
            ) : currentDisplayedJobs.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-24 text-neutral-500 bg-white dark:bg-neutral-900 rounded-2xl border border-neutral-100 dark:border-neutral-800">
                <Search size={48} className="mb-4 text-neutral-300 dark:text-neutral-700" />
                <p className="text-lg font-medium dark:text-neutral-300">
                  {activeTab === 'favorites' 
                    ? '찜한 채용정보가 없습니다.' 
                    : activeTab === 'registered'
                      ? '등록된 구인회사가 없습니다.'
                      : activeTab === 'sites'
                        ? '조건에 맞는 고용24 채용정보가 없습니다.'
                        : '검색 조건에 맞는 채용정보가 없습니다.'}
                </p>
                <p className="text-sm text-neutral-400 mt-2">
                  {activeTab === 'registered'
                    ? '상단의 [구인회사 직접 등록] 버튼을 눌러 새 구인처를 등록해보세요.'
                    : '다른 검색어나 필터 조건으로 찾아보세요.'}
                </p>
                {activeTab === 'registered' && (
                  <button
                    onClick={() => setShowAddModal(true)}
                    className="mt-5 flex items-center gap-1.5 px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-sm font-semibold transition-all shadow-sm cursor-pointer"
                  >
                    <Plus size={16} />
                    구인회사 직접 등록
                  </button>
                )}
              </div>
            ) : (
              <>
                {/* Count summary */}
                <div className="flex items-center justify-between text-xs text-neutral-500 dark:text-neutral-400 px-1">
                  <span>
                    총 <strong className="text-neutral-900 dark:text-white font-bold">
                      {currentDisplayedJobs.length}
                    </strong>건 표시 중
                    {activeTab === 'all' && (
                      <span className="ml-2 text-neutral-400">
                        (직접등록 {filteredDirectJobs.length}건 · SNS {filteredSnsJobs.length}건 · 고용24 {displayedWork24Jobs.length}/{filteredWork24Jobs.length}건)
                      </span>
                    )}
                    {activeTab === 'registered' && (
                      <span className="ml-2 text-neutral-400">
                        (직접등록 {filteredDirectJobs.length}건 · SNS 등록 {filteredSnsJobs.length}건)
                      </span>
                    )}
                    {activeTab === 'sites' && (
                      <span className="ml-2 text-neutral-400">
                        (고용24 채용정보 {displayedWork24Jobs.length}/{filteredWork24Jobs.length}건)
                      </span>
                    )}
                  </span>
                  {activeTab === 'all' && (
                    <span className="text-neutral-400 text-[11px]">
                      우선순위: 직접 등록 구인회사 → SNS 직접 등록 정보 → 고용24 채용정보
                    </span>
                  )}
                </div>

                {/* Cards Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 relative z-10">
                  {currentDisplayedJobs.map((job, idx) => 
                    renderJobCard(job, idx)
                  )}
                </div>

                {/* Infinite Scroll Sentinel & End of list message */}
                {(activeTab === 'all' || activeTab === 'sites') && (
                  <div className="pt-8 pb-12 flex flex-col items-center justify-center">
                    {/* Observer target sentinel */}
                    <div ref={observerSentinelRef} className="h-6 w-full flex items-center justify-center">
                      {isLoadingMoreWork24 ? (
                        <div className="flex items-center gap-2 text-sm text-blue-600 dark:text-blue-400 font-medium">
                          <Loader2 size={20} className="animate-spin" />
                          <span>채용정보를 더 불러오는 중...</span>
                        </div>
                      ) : null}
                    </div>

                    {/* All Loaded Indicator */}
                    {!hasMoreToDisplay && (
                      <motion.div 
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        className="flex items-center gap-2 px-6 py-3 bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 rounded-full text-sm font-medium border border-neutral-200 dark:border-neutral-700 shadow-sm"
                      >
                        <CheckCircle2 size={16} className="text-emerald-500" />
                        <span>모든 채용정보를 불러왔습니다.</span>
                      </motion.div>
                    )}
                  </div>
                )}
              </>
            )}
      </div>

      {/* Direct Company Registration Modal */}
      <AnimatePresence>
        {showAddModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white dark:bg-neutral-900 w-full max-w-lg rounded-2xl overflow-hidden shadow-2xl border border-neutral-200 dark:border-neutral-800 flex flex-col max-h-[90vh]"
            >
              <div className="flex items-center justify-between p-5 border-b border-neutral-200 dark:border-neutral-800">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 bg-emerald-100 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 rounded-xl">
                    <Building2 size={20} />
                  </div>
                  <h3 className="font-bold text-lg text-neutral-900 dark:text-white">
                    구인회사 직접 등록
                  </h3>
                </div>
                <button
                  onClick={() => setShowAddModal(false)}
                  className="p-1.5 rounded-full hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors text-neutral-400"
                >
                  <X size={18} />
                </button>
              </div>

              <form onSubmit={handleCreateDirectJob} className="p-5 overflow-y-auto space-y-4">
                <div>
                  <label className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1">
                    회사명 <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={newJobForm.company}
                    onChange={(e) => setNewJobForm({ ...newJobForm, company: e.target.value })}
                    placeholder="예: (주)한마음테크"
                    className="w-full px-3.5 py-2.5 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm dark:text-white focus:ring-2 focus:ring-blue-500/50 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1">
                    채용제목 <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={newJobForm.title}
                    onChange={(e) => setNewJobForm({ ...newJobForm, title: e.target.value })}
                    placeholder="예: 전자부품 조립 및 검사원 모집 (E-7 / F-2 비자 우대)"
                    className="w-full px-3.5 py-2.5 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm dark:text-white focus:ring-2 focus:ring-blue-500/50 focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1">
                      직종
                    </label>
                    <select
                      value={newJobForm.occupation}
                      onChange={(e) => setNewJobForm({ ...newJobForm, occupation: e.target.value })}
                      className="w-full px-3.5 py-2.5 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm dark:text-white focus:ring-2 focus:ring-blue-500/50 focus:outline-none"
                    >
                      <option value="전기·전자·정보통신">전기·전자·정보통신</option>
                      <option value="화학·환경·섬유·식품">화학·환경·섬유·식품</option>
                      <option value="인쇄·목재·제조 단순">인쇄·목재·제조 단순</option>
                      <option value="기계·금속·재료">기계·금속·재료</option>
                      <option value="사무/총무">사무/총무</option>
                      <option value="기타">기타</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1">
                      근무지역
                    </label>
                    <input
                      type="text"
                      value={newJobForm.location}
                      onChange={(e) => setNewJobForm({ ...newJobForm, location: e.target.value })}
                      placeholder="예: 충남 보령시"
                      className="w-full px-3.5 py-2.5 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm dark:text-white focus:ring-2 focus:ring-blue-500/50 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1">
                      급여조건
                    </label>
                    <input
                      type="text"
                      value={newJobForm.salary}
                      onChange={(e) => setNewJobForm({ ...newJobForm, salary: e.target.value })}
                      placeholder="예: 월급 2,800,000원 이상"
                      className="w-full px-3.5 py-2.5 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm dark:text-white focus:ring-2 focus:ring-blue-500/50 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1">
                      연락처
                    </label>
                    <input
                      type="text"
                      value={newJobForm.contact}
                      onChange={(e) => setNewJobForm({ ...newJobForm, contact: e.target.value })}
                      placeholder="예: 010-1234-5678"
                      className="w-full px-3.5 py-2.5 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm dark:text-white focus:ring-2 focus:ring-blue-500/50 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1">
                    채용 링크 (웹사이트 URL)
                  </label>
                  <input
                    type="url"
                    value={newJobForm.link}
                    onChange={(e) => setNewJobForm({ ...newJobForm, link: e.target.value })}
                    placeholder="예: https://example.com/jobs/123"
                    className="w-full px-3.5 py-2.5 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm dark:text-white focus:ring-2 focus:ring-blue-500/50 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-neutral-700 dark:text-neutral-300 mb-1">
                    상세 직무내용 및 비자 조건
                  </label>
                  <textarea
                    rows={3}
                    value={newJobForm.description}
                    onChange={(e) => setNewJobForm({ ...newJobForm, description: e.target.value })}
                    placeholder="담당업무, 우대사항, 비자발급 지원여부 등"
                    className="w-full px-3.5 py-2.5 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm dark:text-white focus:ring-2 focus:ring-blue-500/50 focus:outline-none resize-none"
                  />
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-neutral-200 dark:border-neutral-800">
                  <button
                    type="button"
                    onClick={() => setShowAddModal(false)}
                    className="px-4 py-2.5 text-sm font-semibold text-neutral-600 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-xl transition-colors"
                  >
                    취소
                  </button>
                  <button
                    type="submit"
                    disabled={isSubmittingDirect}
                    className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-sm font-bold transition-colors disabled:opacity-50 flex items-center gap-1.5"
                  >
                    {isSubmittingDirect && <Loader2 size={16} className="animate-spin" />}
                    등록하기
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
