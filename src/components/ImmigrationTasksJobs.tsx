import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Briefcase, ExternalLink, RefreshCw, Loader2, MapPin, Banknote, Clock, Plus, Search, ChevronDown, Filter, X, Check, Heart, Download } from 'lucide-react';
import * as XLSX from 'xlsx';
import { cn } from '../lib/utils';
import axios from 'axios';
import { collection, getDocs, doc, setDoc, deleteDoc } from 'firebase/firestore';
import { db, auth } from '../firebase';
import { onAuthStateChanged } from 'firebase/auth';

interface Job {
  link: string;
  company: string;
  title: string;
  imageUrl: string;
  tags: string[];
  source?: string;
  regionGroup?: number;
  regionGroupName?: string;
}

const SITES = ["전체", "고용24", "Jobploy", "KoMate", "Workon"];
const JOB_CATEGORIES = [
  "전체", "사무/총무", "마케팅/광고", "고객 관리", "리테일/서비스", 
  "R&D/엔지니어링", "제조/생산/정비", "외식/음료", "건축/시설", "운전/운송/배송"
];

const LOCATIONS = [
  "전체", "서울", "경기", "인천", "강원", "충남", "충북", "대전", 
  "경북", "경남", "대구", "부산", "울산", "전북", "전남", "광주", "제주"
];

const getRegionGroupName = (regionGroup?: number, regionGroupName?: string): string => {
  if (regionGroupName) return regionGroupName;
  if (regionGroup === 1) return "인천·경기·충북·충남";
  if (regionGroup === 2) return "전남·전북";
  if (regionGroup === 3) return "경북·전북";
  if (regionGroup === 4) return "경북·경남";
  return "";
};

export default function ImmigrationTasksJobs() {
  const [activeTab, setActiveTab] = useState<'visa' | 'e74r' | 'favorites'>('visa');
  const [favorites, setFavorites] = useState<Job[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [selectedJob, setSelectedJob] = useState<Job | null>(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (user) {
        const favsRef = collection(db, 'users', user.uid, 'jobFavorites');
        try {
          const snapshot = await getDocs(favsRef);
          const favs: Job[] = [];
          snapshot.forEach(doc => {
            favs.push(doc.data() as Job);
          });
          setFavorites(favs);
        } catch (error) {
          console.error("Error fetching favorites:", error);
        }
      } else {
        setFavorites([]);
      }
    });

    return () => unsubscribe();
  }, []);

  const toggleFavorite = async (job: Job, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    
    const user = auth.currentUser;
    if (!user) {
      alert("로그인이 필요합니다.");
      return;
    }

    const isFav = favorites.some(f => f.link === job.link);
    const docId = btoa(encodeURIComponent(job.link)).replace(/[/+=]/g, '_'); // Safe doc ID
    const docRef = doc(db, 'users', user.uid, 'jobFavorites', docId);

    try {
      if (isFav) {
        setFavorites(prev => prev.filter(f => f.link !== job.link)); // Optimistic UI
        await deleteDoc(docRef);
      } else {
        setFavorites(prev => [...prev, job]); // Optimistic UI
        await setDoc(docRef, job);
      }
    } catch (error) {
      console.error("Error toggling favorite:", error);
      alert("찜 처리 중 오류가 발생했습니다.");
      // Rollback on failure could be implemented here, but ignoring for simplicity
    }
  };

  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [fetchedAt, setFetchedAt] = useState<Date | null>(null);
  
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedJobCategories, setSelectedJobCategories] = useState<string[]>([]);
  const [selectedLocations, setSelectedLocations] = useState<string[]>([]);
  const [selectedSites, setSelectedSites] = useState<string[]>([]);
  const [sortBy, setSortBy] = useState<'recent' | 'deadline'>('recent');
  
  const [openDropdown, setOpenDropdown] = useState<'job' | 'location' | 'site' | 'sort' | null>(null);

  const observerRef = useRef<IntersectionObserver | null>(null);
  
  const lastJobElementRef = useCallback((node: HTMLDivElement | null) => {
    if (loadingMore) return;
    if (observerRef.current) observerRef.current.disconnect();
    
    observerRef.current = new IntersectionObserver(entries => {
      if (entries[0].isIntersecting && hasNextPage && activeTab !== 'favorites') {
        fetchJobs(page + 1, true, activeTab);
      }
    });
    
    if (node) observerRef.current.observe(node);
  }, [loadingMore, hasNextPage, page, activeTab]);

  const fetchJobs = async (pageNum: number = 1, isLoadMore: boolean = false, type: 'visa' | 'e74r' | 'favorites' = activeTab) => {
    if (type === 'favorites') type = 'visa'; // backend only supports visa or e74r, favorites uses local state
    if (isLoadMore) {
      setLoadingMore(true);
    } else {
      setLoading(true);
    }
    setError(null);
    try {
      const queryParams = new URLSearchParams({
        type,
        page: pageNum.toString()
      });
      
      const response = await axios.get(`/api/jobs?${queryParams.toString()}`);
      const fetchedJobs = Array.isArray(response.data?.jobs) ? response.data.jobs : [];
      if (isLoadMore) {
        setJobs(prev => {
          const newJobs = fetchedJobs.filter(
            (newJob: Job) => !prev.some(existingJob => existingJob.link === newJob.link)
          );
          return [...prev, ...newJobs];
        });
      } else {
        setJobs(fetchedJobs);
      }
      setFetchedAt(new Date());
      setHasNextPage(response.data.hasNextPage);
      setPage(pageNum);
    } catch (err) {
      console.error('Failed to fetch jobs:', err);
      setError('채용정보를 불러오는 데 실패했습니다.');
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  };

  // Only fetch jobs from server when activeTab changes (JobPloy ignores search/filters on these tabs)
  useEffect(() => {
    if (activeTab === 'favorites') return;
    fetchJobs(1, false, activeTab);
  }, [activeTab]);

  // Handle click outside to close dropdowns
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (openDropdown && !(e.target as Element).closest('.filter-dropdown-container')) {
        setOpenDropdown(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [openDropdown]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
  };

  const toggleCategory = (category: string) => {
    if (category === "전체") {
      setSelectedJobCategories([]);
      setOpenDropdown(null);
      return;
    }
    
    setSelectedJobCategories(prev => {
      if (prev.includes(category)) {
        return prev.filter(c => c !== category);
      } else {
        return [...prev, category];
      }
    });
  };

  const toggleLocation = (location: string) => {
    if (location === "전체") {
      setSelectedLocations([]);
      setOpenDropdown(null);
      return;
    }
    
    setSelectedLocations(prev => {
      if (prev.includes(location)) {
        return prev.filter(l => l !== location);
      } else {
        return [...prev, location];
      }
    });
  };

  const toggleSite = (site: string) => {
    if (site === "전체") {
      setSelectedSites([]);
      setOpenDropdown(null);
      return;
    }
    
    setSelectedSites(prev => {
      if (prev.includes(site)) {
        return prev.filter(s => s !== site);
      } else {
        return [...prev, site];
      }
    });
  };

  const removeFilter = (type: 'site' | 'category' | 'location', value: string) => {
    if (type === 'site') {
      setSelectedSites(prev => prev.filter(s => s !== value));
    } else if (type === 'category') {
      setSelectedJobCategories(prev => prev.filter(c => c !== value));
    } else if (type === 'location') {
      setSelectedLocations(prev => prev.filter(l => l !== value));
    }
  };

  const getDropdownLabel = (items: string[]) => {
    if (items.length === 0) return "전체";
    if (items.length === 1) return items[0];
    return `${items[0]} 외 ${items.length - 1}`;
  };

  const [downloadingExcel, setDownloadingExcel] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState(0);

  const downloadExcel = async () => {
    if (downloadingExcel) return;
    setDownloadingExcel(true);
    setDownloadProgress(0);
    
    try {
      const data = [];
      for (let i = 0; i < filteredJobs.length; i++) {
        const job = filteredJobs[i];
        const visaMatch = job.tags.find(t => /[A-Z]-\d/.test(t) || t.includes('비자') || t.includes('F-') || t.includes('E-'));
        const locationTag = job.tags.find(t => t.includes('서울') || t.includes('경기') || t.includes('인천') || t.includes('부산') || t.includes('대구') || t.includes('광주') || t.includes('대전') || t.includes('울산') || t.includes('세종') || t.includes('강원') || t.includes('충북') || t.includes('충남') || t.includes('전북') || t.includes('전남') || t.includes('경북') || t.includes('경남') || t.includes('제주') || t.includes('전국'));
        
        let contact = "상세 링크 참조";
        let address = locationTag || "상세 링크 참조";
        let extraDetails: any = {};

        try {
          const res = await axios.get(`/api/job-contact?url=${encodeURIComponent(job.link)}`);
          if (res.data.contact && res.data.contact !== '상세 링크 참조') contact = res.data.contact;
          if (res.data.address && res.data.address !== '상세 링크 참조') address = res.data.address;
          if (res.data.details) extraDetails = res.data.details;
        } catch (e) {}

        if (job.source === 'jobploy') {
          contact = "온라인 지원";
        }

        const rowData: any = {
          "지역": locationTag || "-",
          "업체명": job.company,
          "연락처": contact,
          "직무": job.title,
          "비자 종류": visaMatch || "-",
          "업체 주소": address,
          "출처": job.source === 'jobploy' ? 'Jobploy' : job.source === 'work24' ? '고용24' : job.source === 'komate' ? 'KoMate' : job.source === 'workon' ? 'Workon' : job.source,
          "채용 링크": job.link,
          "직무내용": extraDetails.jobDesc || "-",
          "학력": extraDetails.education || "-",
          "경력": extraDetails.experience || "-",
          "임금조건": extraDetails.wage || "-",
          "고용형태": extraDetails.empType || "-",
          "근무형태": extraDetails.workType || "-",
          "상세근무시간": extraDetails.workTime || "-",
          "복리후생": extraDetails.welfare || "-",
          "우대조건": extraDetails.preferences || "-",
          "기타우대사항": extraDetails.otherPreferences || "-",
          "접수방법": extraDetails.applyMethod || "-",
          "제출서류": extraDetails.documents || "-"
        };

        data.push(rowData);
        
        setDownloadProgress(Math.round(((i + 1) / filteredJobs.length) * 100));
      }

      const worksheet = XLSX.utils.json_to_sheet(data);
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, "채용정보");
      XLSX.writeFile(workbook, `채용정보_${formatDate(new Date()).replace(/[:. ]/g, '')}.xlsx`);
    } catch (error) {
      console.error('Excel download failed', error);
      alert('엑셀 다운로드 중 오류가 발생했습니다.');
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

  // Client-side filtering
  const filteredJobs = useMemo(() => {
    const targetJobs = (activeTab === 'favorites' ? favorites : jobs) || [];
    let result = targetJobs.filter(job => {
      const company = job.company || "";
      const title = job.title || "";
      const tags = job.tags || [];
      
      // 1. Search Query
      if (searchQuery.trim()) {
        const lowerQuery = searchQuery.toLowerCase().trim();
        const matchesSearch = 
          company.toLowerCase().includes(lowerQuery) ||
          title.toLowerCase().includes(lowerQuery) ||
          tags.some(tag => tag.toLowerCase().includes(lowerQuery));
        
        if (!matchesSearch) return false;
      }
      
      // 2. Job Categories
      if (selectedJobCategories.length > 0) {
        const matchesCategory = selectedJobCategories.some(cat => {
          const keyword = cat.split('/')[0];
          return tags.some(tag => tag.includes(keyword)) || title.includes(keyword);
        });
        if (!matchesCategory) return false;
      }
      
      // 3. Locations
      if (selectedLocations.length > 0) {
        const matchesLocation = selectedLocations.some(loc => 
          tags.some(tag => tag.includes(loc)) || company.includes(loc) || title.includes(loc)
        );
        if (!matchesLocation) return false;
      }

      // 4. Sites
      if (selectedSites.length > 0) {
        const matchesSite = selectedSites.some(site => {
          if (site === 'Jobploy' && job.source === 'jobploy') return true;
          if (site === '고용24' && job.source === 'work24') return true;
          if (site === 'KoMate' && job.source === 'komate') return true;
          if (site === 'Workon' && job.source === 'workon') return true;
          return false;
        });
        if (!matchesSite) return false;
      }
      
      return true;
    });

    if (sortBy === 'deadline') {
      return [...result].reverse();
    }
    return result;
  }, [jobs, favorites, activeTab, searchQuery, selectedJobCategories, selectedLocations, selectedSites, sortBy]);

  return (
    <>
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-4">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 rounded-2xl">
            <Briefcase size={24} />
          </div>
          <div>
            <h2 className="text-2xl font-bold dark:text-white flex items-center gap-3">
              채용정보
              {fetchedAt && (
                <span className="text-xs font-normal text-neutral-400 dark:text-neutral-500 mt-1">
                  {formatDate(fetchedAt)}
                </span>
              )}
            </h2>
            <p className="text-sm text-neutral-500 dark:text-neutral-400">비자지원 및 인구감소지역 채용공고를 확인하세요.</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={downloadExcel}
            disabled={downloadingExcel}
            title="엑셀 다운로드"
            className="relative flex items-center justify-center p-2.5 bg-green-50 dark:bg-green-900/30 text-green-600 dark:text-green-400 border border-green-200 dark:border-green-800 rounded-xl hover:bg-green-100 dark:hover:bg-green-900/50 transition-colors disabled:opacity-50 overflow-hidden"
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
          <button
            onClick={() => fetchJobs(1, false, activeTab)}
            disabled={loading}
            className="flex items-center justify-center gap-2 px-4 py-2 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl hover:bg-neutral-50 dark:hover:bg-neutral-700 transition-colors text-sm font-medium disabled:opacity-50"
          >
            {loading && !loadingMore ? <Loader2 size={16} className="animate-spin" /> : <RefreshCw size={16} />}
            새로고침
          </button>
        </div>
      </div>

      <div className="flex items-center space-x-1 p-1 bg-neutral-100 dark:bg-neutral-800 rounded-xl mb-4 max-w-max">
        <button
          onClick={() => setActiveTab('visa')}
          className={cn(
            "px-6 py-2 text-sm font-bold rounded-lg transition-all",
            activeTab === 'visa' 
              ? "bg-white dark:bg-neutral-900 text-blue-600 dark:text-blue-400 shadow-sm" 
              : "text-neutral-500 hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-300"
          )}
        >
          전체
        </button>
        <div className="w-px h-4 bg-neutral-300 dark:bg-neutral-600 mx-1"></div>
        <button
          onClick={() => setActiveTab('e74r')}
          className={cn(
            "px-6 py-2 text-sm font-bold rounded-lg transition-all",
            activeTab === 'e74r' 
              ? "bg-white dark:bg-neutral-900 text-blue-600 dark:text-blue-400 shadow-sm" 
              : "text-neutral-500 hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-300"
          )}
        >
          E-7-4R(인구감소채용)
        </button>
        <div className="w-px h-4 bg-neutral-300 dark:bg-neutral-600 mx-1"></div>
        <button
          onClick={() => setActiveTab('favorites')}
          className={cn(
            "px-4 py-2 text-sm font-bold rounded-lg transition-all flex items-center justify-center gap-1.5",
            activeTab === 'favorites' 
              ? "bg-white dark:bg-neutral-900 text-pink-500 shadow-sm" 
              : "text-neutral-500 hover:text-pink-500 dark:text-neutral-400 dark:hover:text-pink-400"
          )}
        >
          <Heart size={18} className={activeTab === 'favorites' ? "fill-pink-500" : ""} />
        </button>
      </div>

      {/* Filter Row */}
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
                {sortBy === 'recent' ? '등록일순' : '마감일순'}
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
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Site Dropdown */}
          <div className="relative">
            <button 
              onClick={() => setOpenDropdown(openDropdown === 'site' ? null : 'site')}
              className="flex items-center gap-2 px-4 py-2.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-colors text-sm min-w-[130px] justify-between"
            >
              <span className="text-neutral-500 dark:text-neutral-400">채용사이트</span>
              <span className="font-bold text-neutral-900 dark:text-white truncate max-w-[80px]">
                {getDropdownLabel(selectedSites)}
              </span>
              <ChevronDown size={14} className="text-neutral-400" />
            </button>
            <AnimatePresence>
              {openDropdown === 'site' && (
                <motion.div 
                  initial={{ opacity: 0, y: 5 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 5 }}
                  transition={{ duration: 0.15 }}
                  className="absolute top-full left-0 mt-2 w-56 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl shadow-lg overflow-hidden flex flex-col z-50"
                >
                  <div className="w-full max-h-64 overflow-y-auto p-1">
                    {SITES.map(site => {
                      const isSelected = site === "전체" 
                        ? selectedSites.length === 0 
                        : selectedSites.includes(site);
                      
                      return (
                        <button
                          key={site}
                          onClick={() => toggleSite(site)}
                          className={cn(
                            "w-full flex items-center justify-between px-4 py-2.5 text-sm rounded-lg transition-colors",
                            isSelected
                              ? "text-blue-600 dark:text-blue-400 font-bold bg-blue-50 dark:bg-blue-900/20"
                              : "text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                          )}
                        >
                          {site}
                          {isSelected && <Check size={16} />}
                        </button>
                      );
                    })}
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
              <span className="text-neutral-500 dark:text-neutral-400">직무</span>
              <span className="font-bold text-neutral-900 dark:text-white truncate max-w-[80px]">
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
                            "w-full flex items-center justify-between px-4 py-2.5 text-sm rounded-lg transition-colors",
                            isSelected
                              ? "text-blue-600 dark:text-blue-400 font-bold bg-blue-50 dark:bg-blue-900/20"
                              : "text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                          )}
                        >
                          {category}
                          {isSelected && <Check size={16} />}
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
              <span className="font-bold text-neutral-900 dark:text-white truncate max-w-[60px]">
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
                            "w-full flex items-center justify-between px-4 py-2.5 text-sm rounded-lg transition-colors",
                            isSelected
                              ? "text-blue-600 dark:text-blue-400 font-bold bg-blue-50 dark:bg-blue-900/20"
                              : "text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                          )}
                        >
                          {location}
                          {isSelected && <Check size={16} />}
                        </button>
                      );
                    })}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>

        {/* Selected Badges Row */}
        {(selectedSites.length > 0 || selectedJobCategories.length > 0 || selectedLocations.length > 0) && (
          <div className="flex flex-wrap gap-2 pb-1">
            {selectedSites.map(site => (
              <span key={"site-" + site} className="inline-flex items-center gap-1 px-3 py-1 bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 rounded-full text-xs font-medium">
                {site}
                <button onClick={() => removeFilter('site', site)} className="hover:text-indigo-900 dark:hover:text-indigo-100 p-0.5 rounded-full hover:bg-indigo-200 dark:hover:bg-indigo-800 transition-colors"><X size={12} /></button>
              </span>
            ))}
            {selectedJobCategories.map(cat => (
              <span key={"cat-" + cat} className="inline-flex items-center gap-1 px-3 py-1 bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 rounded-full text-xs font-medium">
                {cat}
                <button onClick={() => removeFilter('category', cat)} className="hover:text-blue-900 dark:hover:text-blue-100 p-0.5 rounded-full hover:bg-blue-200 dark:hover:bg-blue-800 transition-colors"><X size={12} /></button>
              </span>
            ))}
            {selectedLocations.map(loc => (
              <span key={"loc-" + loc} className="inline-flex items-center gap-1 px-3 py-1 bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 rounded-full text-xs font-medium">
                {loc}
                <button onClick={() => removeFilter('location', loc)} className="hover:text-emerald-900 dark:hover:text-emerald-100 p-0.5 rounded-full hover:bg-emerald-200 dark:hover:bg-emerald-800 transition-colors"><X size={12} /></button>
              </span>
            ))}
            <button 
              onClick={() => { setSelectedSites([]); setSelectedJobCategories([]); setSelectedLocations([]); }}
              className="text-xs text-neutral-500 hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-300 px-2 underline underline-offset-2"
            >
              초기화
            </button>
          </div>
        )}

        {/* Search Bar */}
        <form onSubmit={handleSearchSubmit} className="relative w-full">
          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
            <Search size={16} className="text-neutral-400" />
          </div>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="검색어를 입력해주세요"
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
        </form>
      </div>

      {loading && !loadingMore && jobs.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-neutral-500">
          <Loader2 size={48} className="animate-spin mb-4 text-blue-500" />
          <p>채용정보를 불러오는 중입니다...</p>
        </div>
      ) : error && !loadingMore && jobs.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-neutral-500">
          <Briefcase size={48} className="mb-4 text-neutral-300" />
          <p className="text-lg font-medium text-red-500">{error}</p>
          <button onClick={() => fetchJobs(1, false, activeTab)} className="mt-4 px-4 py-2 bg-neutral-100 dark:bg-neutral-800 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors">
            다시 시도
          </button>
        </div>
      ) : filteredJobs.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-neutral-500 bg-white dark:bg-neutral-900 rounded-2xl border border-neutral-100 dark:border-neutral-800">
          <Search size={48} className="mb-4 text-neutral-300 dark:text-neutral-700" />
          <p className="text-lg font-medium dark:text-neutral-300">검색 결과가 없습니다.</p>
          <p className="text-sm text-neutral-400 mt-2">다른 조건으로 검색하시거나 목록을 더 불러와 보세요.</p>
          {hasNextPage && (
            <button 
              onClick={() => fetchJobs(page + 1, true, activeTab)}
              disabled={loadingMore}
              className="mt-6 flex items-center gap-2 px-6 py-2.5 bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 font-bold rounded-xl hover:bg-blue-100 dark:hover:bg-blue-900/50 transition-colors disabled:opacity-50"
            >
              {loadingMore ? <Loader2 size={18} className="animate-spin" /> : <RefreshCw size={18} />}
              더 불러오기
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 relative z-10">
            {filteredJobs.map((job, idx) => (
              <motion.a
                key={`${job.link}-${idx}`}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: (idx % 15) * 0.05 }}
                href={job.link}
                target="_blank"
                rel="noopener noreferrer"
                className="group relative flex flex-col bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden hover:shadow-lg transition-all hover:-translate-y-1"
              >
                <button
                  onClick={(e) => toggleFavorite(job, e)}
                  className="absolute top-3 right-3 z-10 p-2 rounded-full bg-black/20 hover:bg-black/40 transition-colors backdrop-blur-sm"
                >
                  <Heart 
                    size={20} 
                    className={favorites.some(f => f.link === job.link) ? "fill-pink-500 text-pink-500" : "text-white"} 
                  />
                </button>
                {job.imageUrl ? (
                  <div className="h-48 w-full overflow-hidden bg-neutral-100 dark:bg-neutral-800 relative">
                    <img src={job.imageUrl} alt={job.company} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                  </div>
                ) : (
                  <div className="h-48 w-full bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center relative">
                    <Briefcase size={48} className="text-neutral-300 dark:text-neutral-600" />
                  </div>
                )}
                
                <div className="p-5 flex flex-col flex-1">
                  <div className="text-sm font-bold text-blue-600 dark:text-blue-400 mb-2 truncate">
                    {job.company}
                  </div>
                  <h3 className="text-lg font-bold dark:text-white line-clamp-2 mb-4 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                    {job.title}
                  </h3>
                  
                  <div className="mt-auto space-y-3">
                    <div className="flex flex-wrap gap-2">
                      {(() => {
                        const displayTags = [...job.tags];
                        if (job.source === "work24" && job.regionGroup) {
                          const rgName = getRegionGroupName(job.regionGroup, job.regionGroupName);
                          if (rgName && !displayTags.includes(rgName)) {
                            displayTags.push(rgName);
                          }
                        }
                        return displayTags.map((tag, i) => (
                          <span key={i} className={cn(
                            "text-xs px-2 py-1 rounded-md border",
                            tag.includes("인구감소") 
                              ? "bg-blue-50 dark:bg-blue-900/20 border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-300 font-medium"
                              : tag.includes("비자")
                                ? "bg-indigo-50 dark:bg-indigo-900/20 border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 font-medium"
                                : (tag === "인천·경기·충북·충남" || tag === "전남·전북" || tag === "경북·전북" || tag === "경북·경남")
                                  ? "bg-teal-50 dark:bg-teal-900/20 border-teal-200 dark:border-teal-800 text-teal-700 dark:text-teal-300 font-medium"
                                  : "bg-neutral-50 dark:bg-neutral-800/50 border-neutral-200 dark:border-neutral-700 text-neutral-600 dark:text-neutral-400"
                          )}>
                            {tag}
                          </span>
                        ));
                      })()}
                    </div>
                  </div>
                </div>
              </motion.a>
            ))}
          </div>
          
          {hasNextPage && (
            <div ref={lastJobElementRef} className="flex justify-center pt-8 pb-4">
              <Loader2 size={32} className="animate-spin text-blue-500" />
            </div>
          )}
        </>
      )}
    </div>

      <AnimatePresence>
        {selectedJob && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
            onClick={() => setSelectedJob(null)}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-white dark:bg-neutral-900 w-full max-w-6xl h-[90vh] rounded-2xl flex flex-col overflow-hidden shadow-2xl border border-neutral-200 dark:border-neutral-800"
            >
              <div className="flex items-center justify-between p-4 border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900">
                <div className="flex items-center gap-3">
                  <h3 className="font-bold text-lg text-neutral-900 dark:text-white line-clamp-1">
                    {selectedJob.company} - {selectedJob.title}
                  </h3>
                  <a 
                    href={selectedJob.link} 
                    target="_blank" 
                    rel="noopener noreferrer"
                    className="flex items-center gap-1 text-sm text-blue-500 hover:text-blue-600"
                  >
                    새창으로 열기 <ExternalLink size={14} />
                  </a>
                </div>
                <button
                  onClick={() => setSelectedJob(null)}
                  className="p-2 rounded-full hover:bg-neutral-200 dark:hover:bg-neutral-800 transition-colors"
                >
                  <X size={20} className="text-neutral-500" />
                </button>
              </div>
              <div className="flex-1 w-full bg-neutral-100 dark:bg-neutral-950 relative">
                <iframe
                  src={selectedJob.link}
                  className="absolute inset-0 w-full h-full border-0"
                  sandbox="allow-same-origin allow-scripts allow-popups allow-forms"
                />
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
