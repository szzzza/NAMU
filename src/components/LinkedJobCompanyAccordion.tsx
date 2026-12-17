import React, { useState, useEffect, useMemo } from 'react';
import { 
  Building2, 
  Search, 
  ChevronDown, 
  CheckCircle2, 
  MapPin, 
  Banknote, 
  Phone, 
  X, 
  ExternalLink, 
  Folder, 
  Briefcase,
  RefreshCw,
  Loader2
} from 'lucide-react';
import { collection, getDocs, doc, updateDoc, query, orderBy } from 'firebase/firestore';
import { db } from '../firebase';
import { cn } from '../lib/utils';
import { UnifiedJobCard } from './ImmigrationTasksJobs';

interface LinkedJobCompanyAccordionProps {
  formData: any;
  setFormData: React.Dispatch<React.SetStateAction<any>>;
  isReadOnly?: boolean;
  defaultOpen?: boolean;
  onToast?: (message: string, type: 'success' | 'error' | 'info') => void;
}

export default function LinkedJobCompanyAccordion({
  formData,
  setFormData,
  isReadOnly = false,
  defaultOpen = false,
  onToast
}: LinkedJobCompanyAccordionProps) {
  const isLinked = Boolean(formData.targetJobId || formData.targetJobCompany);
  const [isOpen, setIsOpen] = useState(defaultOpen || isLinked);
  const [directJobs, setDirectJobs] = useState<UnifiedJobCard[]>([]);
  const [loadingJobs, setLoadingJobs] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [isChangingCompany, setIsChangingCompany] = useState(!isLinked);

  // Fetch direct registered jobs
  const fetchRegisteredJobs = async () => {
    setLoadingJobs(true);
    try {
      const q = query(collection(db, 'jobs'), orderBy('createdAt', 'desc'));
      const snapshot = await getDocs(q);
      const list: UnifiedJobCard[] = [];
      snapshot.forEach(docSnap => {
        const data = docSnap.data();
        if ((!data.source || data.source === 'direct') && !data.site) {
          list.push({
            id: `direct_${docSnap.id}`,
            type: 'direct',
            company: data.company || data.companyName || '등록회사',
            title: data.title || data.jobTitle || '채용공고',
            occupation: data.occupation || data.jobRole || '기타',
            location: data.location || data.address || '',
            address: data.address || '',
            detailAddress: data.detailAddress || '',
            businessNumber: data.businessNumber || '',
            jobDuty: data.jobDuty || '',
            workStartTime: data.workStartTime || '',
            workEndTime: data.workEndTime || '',
            breakStartTime: data.breakStartTime || '',
            breakEndTime: data.breakEndTime || '',
            salary: data.salary || '협의',
            visa: data.visa || '',
            bonus: data.bonus || '',
            meals: data.meals || [],
            dormitory: data.dormitory || 'O',
            dormitoryNote: data.dormitoryNote || '',
            contacts: data.contacts || (data.contact ? [{ id: '1', label: '연락처', phone: data.contact }] : []),
            contact: data.contact || '',
            regDate: data.createdAt ? data.createdAt.substring(0, 10) : '',
            closeDate: data.closeDate || '채용시까지',
            url: data.link || data.url || '',
            link: data.link || data.url || '',
            source: 'direct',
            tags: data.tags || ['등록회사'],
            content: data.description || data.content || '',
            status: (data.status as any) || '등록',
            driveFolderId: data.driveFolderId || '',
            driveFolderWebViewLink: data.driveFolderWebViewLink || ''
          });
        }
      });
      setDirectJobs(list);
    } catch (err) {
      console.warn('Failed to fetch registered jobs for accordion:', err);
    } finally {
      setLoadingJobs(false);
    }
  };

  useEffect(() => {
    if (isOpen && directJobs.length === 0) {
      fetchRegisteredJobs();
    }
  }, [isOpen]);

  // Filtered jobs
  const filteredJobs = useMemo(() => {
    if (!searchQuery.trim()) return directJobs;
    const q = searchQuery.toLowerCase().replace(/[^a-z0-9가-힣]/g, '');
    return directJobs.filter(job => {
      const matchComp = (job.company || '').toLowerCase().replace(/[^a-z0-9가-힣]/g, '').includes(q);
      const matchTitle = (job.title || '').toLowerCase().replace(/[^a-z0-9가-힣]/g, '').includes(q);
      const matchVisa = (job.visa || '').toLowerCase().replace(/[^a-z0-9가-힣]/g, '').includes(q);
      const matchLoc = (job.location || job.address || '').toLowerCase().replace(/[^a-z0-9가-힣]/g, '').includes(q);
      return matchComp || matchTitle || matchVisa || matchLoc;
    });
  }, [directJobs, searchQuery]);

  // Handle select company
  const handleSelectJobCompany = async (job: UnifiedJobCard) => {
    if (isReadOnly) return;
    const primaryContact = (job.contacts && job.contacts[0]?.phone) || job.contact || '';
    
    const updates = {
      targetJobId: job.id,
      targetJobCompany: job.company,
      targetJobTitle: job.title,
      targetJobVisa: job.visa || '',
      targetJobLocation: job.location || '',
      targetJobSalary: job.salary || '',
      targetJobContact: primaryContact,
      targetJobAddress: job.address || '',
      targetJobStatus: job.status || '등록',
      targetJobDriveFolderId: job.driveFolderId || '',
      targetJobDriveFolderWebViewLink: job.driveFolderWebViewLink || ''
    };

    setFormData((prev: any) => ({
      ...prev,
      ...updates
    }));
    setIsChangingCompany(false);

    // If existing seeker has ID, update Firestore directly as well
    if (formData.id) {
      try {
        await updateDoc(doc(db, 'foreign_job_seekers', formData.id), updates);
        onToast?.(`'${job.company}' 회사와 연동되었습니다.`, 'success');
      } catch (err) {
        console.warn('Auto-saving linked company to Firestore error:', err);
      }
    }
  };

  // Handle unlink company
  const handleUnlinkCompany = async (e?: React.MouseEvent) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    if (isReadOnly) return;

    const updates = {
      targetJobId: '',
      targetJobCompany: '',
      targetJobTitle: '',
      targetJobVisa: '',
      targetJobLocation: '',
      targetJobSalary: '',
      targetJobContact: '',
      targetJobAddress: '',
      targetJobStatus: '',
      targetJobDriveFolderId: '',
      targetJobDriveFolderWebViewLink: ''
    };

    setFormData((prev: any) => ({
      ...prev,
      ...updates
    }));
    setIsChangingCompany(true);

    const docId = formData?.id || (formData as any)?.docId;
    if (docId) {
      try {
        await updateDoc(doc(db, 'foreign_job_seekers', docId), updates);
        onToast?.('구직회사 연동이 해제되었습니다.', 'info');
      } catch (err) {
        console.warn('Unlink company from Firestore error:', err);
      }
    } else {
      onToast?.('구직회사 연동이 해제되었습니다.', 'info');
    }
  };

  const getStatusBadgeClass = (status?: string) => {
    switch (status) {
      case '진행':
        return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700';
      case '보류':
        return 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border-amber-300 dark:border-amber-700';
      case '마감':
        return 'bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400 border-neutral-300 dark:border-neutral-700';
      default:
        return 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300 border-blue-300 dark:border-blue-700';
    }
  };

  return (
    <div className="border border-neutral-200 dark:border-neutral-700/80 rounded-2xl overflow-hidden bg-white dark:bg-neutral-900 shadow-xs transition-all">
      {/* Accordion Header */}
      <button
        type="button"
        onClick={() => setIsOpen(prev => !prev)}
        className="w-full flex items-center justify-between p-4 bg-neutral-50/70 dark:bg-neutral-800/40 hover:bg-neutral-100/70 dark:hover:bg-neutral-800/70 transition-colors text-left select-none cursor-pointer"
      >
        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="p-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-900/30 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/50">
            <Building2 size={18} />
          </div>
          <span className="font-bold text-sm text-neutral-900 dark:text-white">
            구직회사
          </span>
          {isLinked ? (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
              <CheckCircle2 size={12} className="text-emerald-600 dark:text-emerald-400" />
              등록회사 연동됨
            </span>
          ) : (
            <span className="px-2 py-0.5 rounded-full text-xs font-medium bg-neutral-100 dark:bg-neutral-800 text-neutral-500 dark:text-neutral-400">
              미연동
            </span>
          )}
        </div>

        <div className="flex items-center gap-3">
          {isLinked && formData.targetJobCompany && (
            <div className="hidden sm:flex items-center gap-1.5 text-xs font-medium text-neutral-600 dark:text-neutral-300">
              <span className="font-bold text-emerald-600 dark:text-emerald-400">
                {formData.targetJobCompany}
              </span>
              {formData.targetJobTitle && (
                <span className="text-neutral-400 truncate max-w-[150px]">
                  ({formData.targetJobTitle})
                </span>
              )}
            </div>
          )}
          {!isLinked && (
            <span className="hidden sm:inline text-xs text-blue-600 dark:text-blue-400 font-medium">
              등록회사 검색 및 연동 +
            </span>
          )}
          <ChevronDown
            size={18}
            className={cn(
              "text-neutral-400 transition-transform duration-200",
              isOpen && "rotate-180 text-neutral-700 dark:text-neutral-200"
            )}
          />
        </div>
      </button>

      {/* Accordion Content */}
      {isOpen && (
        <div className="p-4 sm:p-5 border-t border-neutral-200/80 dark:border-neutral-800 space-y-4 animate-in fade-in duration-150">
          {/* 1. If a company is already linked, show the linked company card */}
          {isLinked && formData.targetJobCompany && (
            <div className="p-4 rounded-2xl bg-gradient-to-br from-emerald-50/60 to-blue-50/40 dark:from-emerald-950/20 dark:to-blue-950/20 border border-emerald-200/80 dark:border-emerald-800/60 shadow-xs space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-bold px-2 py-0.5 rounded bg-emerald-600 text-white shadow-xs">
                      등록회사
                    </span>
                    {formData.targetJobStatus && (
                      <span className={cn("text-xs font-bold px-2 py-0.5 rounded border", getStatusBadgeClass(formData.targetJobStatus))}>
                        {formData.targetJobStatus}
                      </span>
                    )}
                    <h5 className="font-bold text-base text-neutral-900 dark:text-white">
                      {formData.targetJobCompany}
                    </h5>
                  </div>
                  {formData.targetJobTitle && (
                    <p className="text-xs font-medium text-neutral-700 dark:text-neutral-300">
                      {formData.targetJobTitle}
                    </p>
                  )}
                </div>

                {!isReadOnly && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setIsChangingCompany(prev => !prev)}
                      className="px-2.5 py-1 text-xs font-bold text-neutral-600 dark:text-neutral-300 hover:text-blue-600 dark:hover:text-blue-400 bg-white dark:bg-neutral-800 hover:bg-blue-50 dark:hover:bg-blue-900/30 border border-neutral-200 dark:border-neutral-700 rounded-lg transition-colors cursor-pointer shadow-xs"
                    >
                      {isChangingCompany ? '검색창 닫기' : '회사 변경'}
                    </button>
                    <button
                      type="button"
                      onClick={handleUnlinkCompany}
                      className="p-1.5 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 border border-red-200 dark:border-red-800/50 rounded-lg transition-colors flex items-center justify-center cursor-pointer shadow-xs"
                      title="연동 해제"
                    >
                      <X size={15} className="text-red-500" />
                    </button>
                  </div>
                )}
              </div>

              {/* Company Details Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs pt-1">
                {formData.targetJobVisa && (
                  <div className="p-2.5 bg-white/80 dark:bg-neutral-800/80 rounded-xl border border-neutral-100 dark:border-neutral-700/60">
                    <span className="text-neutral-400 block mb-0.5">채용 비자</span>
                    <span className="font-bold text-blue-600 dark:text-blue-400">{formData.targetJobVisa}</span>
                  </div>
                )}
                {formData.targetJobSalary && (
                  <div className="p-2.5 bg-white/80 dark:bg-neutral-800/80 rounded-xl border border-neutral-100 dark:border-neutral-700/60">
                    <span className="text-neutral-400 block mb-0.5">급여조건</span>
                    <span className="font-bold text-neutral-800 dark:text-neutral-200">{formData.targetJobSalary}</span>
                  </div>
                )}
                {formData.targetJobContact && (
                  <div className="p-2.5 bg-white/80 dark:bg-neutral-800/80 rounded-xl border border-neutral-100 dark:border-neutral-700/60">
                    <span className="text-neutral-400 block mb-0.5">연락처</span>
                    <span className="font-bold text-neutral-800 dark:text-neutral-200 font-mono">{formData.targetJobContact}</span>
                  </div>
                )}
                {(formData.targetJobAddress || formData.targetJobLocation) && (
                  <div className="p-2.5 bg-white/80 dark:bg-neutral-800/80 rounded-xl border border-neutral-100 dark:border-neutral-700/60 sm:col-span-2 lg:col-span-3 flex items-start gap-2">
                    <MapPin size={14} className="text-emerald-500 shrink-0 mt-0.5" />
                    <span className="font-medium text-neutral-800 dark:text-neutral-200">
                      {formData.targetJobAddress || formData.targetJobLocation}
                    </span>
                  </div>
                )}
              </div>

              {/* Google Drive Folder link button */}
              {(formData.targetJobDriveFolderWebViewLink || formData.targetJobDriveFolderId) && (
                <div className="pt-1">
                  <a
                    href={formData.targetJobDriveFolderWebViewLink || `https://drive.google.com/drive/folders/${formData.targetJobDriveFolderId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-amber-700 dark:text-amber-300 bg-amber-50 hover:bg-amber-100 dark:bg-amber-950/40 dark:hover:bg-amber-900/50 border border-amber-200 dark:border-amber-800 rounded-xl transition-colors shadow-xs"
                  >
                    <Folder size={14} className="text-amber-600" />
                    해당 등록회사 Google Drive 자료 폴더 열기
                    <ExternalLink size={12} className="opacity-70" />
                  </a>
                </div>
              )}
            </div>
          )}

          {/* 2. Search & Select Registered Company Section */}
          {(!isLinked || isChangingCompany) && !isReadOnly && (
            <div className="space-y-3 pt-1">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-bold text-neutral-700 dark:text-neutral-300 flex items-center gap-1.5">
                  <Search size={14} className="text-blue-500" />
                  등록회사 검색 및 선택
                </label>
                <button
                  type="button"
                  onClick={fetchRegisteredJobs}
                  disabled={loadingJobs}
                  className="text-xs text-neutral-500 hover:text-blue-600 dark:hover:text-blue-400 flex items-center gap-1 cursor-pointer"
                  title="새로고침"
                >
                  <RefreshCw size={12} className={cn(loadingJobs && "animate-spin text-blue-500")} />
                  목록 새로고침
                </button>
              </div>

              {/* Search Bar */}
              <div className="relative">
                <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="등록회사명, 채용제목, 비자(예: E-7-4), 지역 등으로 검색..."
                  className="w-full pl-10 pr-9 py-2.5 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-xs dark:text-white focus:ring-2 focus:ring-blue-500/40 focus:outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 cursor-pointer"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>

              {/* Company Results List */}
              <div className="max-h-64 overflow-y-auto space-y-2 border border-neutral-200/80 dark:border-neutral-700/80 rounded-2xl p-2 bg-neutral-50/50 dark:bg-neutral-900/50">
                {loadingJobs ? (
                  <div className="py-8 flex flex-col items-center justify-center gap-2 text-neutral-400">
                    <Loader2 size={24} className="animate-spin text-blue-500" />
                    <span className="text-xs">등록회사 목록을 불러오고 있습니다...</span>
                  </div>
                ) : filteredJobs.length === 0 ? (
                  <div className="py-8 text-center text-xs text-neutral-400">
                    {searchQuery ? `'${searchQuery}'에 해당하는 등록회사가 없습니다.` : '등록된 구인회사가 없습니다.'}
                  </div>
                ) : (
                  filteredJobs.map((job) => {
                    const isSelected = formData.targetJobId === job.id || formData.targetJobCompany === job.company;
                    const primaryContact = (job.contacts && job.contacts[0]?.phone) || job.contact || '';
                    return (
                      <div
                        key={job.id}
                        className={cn(
                          "p-3 rounded-xl border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3",
                          isSelected
                            ? "bg-emerald-50/90 dark:bg-emerald-950/40 border-emerald-300 dark:border-emerald-700"
                            : "bg-white dark:bg-neutral-800 hover:bg-blue-50/50 dark:hover:bg-blue-950/20 border-neutral-200 dark:border-neutral-700"
                        )}
                      >
                        <div className="space-y-1 flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-[11px] font-bold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                              등록회사
                            </span>
                            {job.status && (
                              <span className={cn("text-[11px] font-bold px-1.5 py-0.5 rounded border", getStatusBadgeClass(job.status))}>
                                {job.status}
                              </span>
                            )}
                            <h6 className="font-bold text-sm text-neutral-900 dark:text-white truncate">
                              {job.company}
                            </h6>
                          </div>

                          <div className="text-xs text-neutral-600 dark:text-neutral-300 truncate">
                            {job.title}
                          </div>

                          <div className="flex items-center gap-3 text-[11px] text-neutral-500 dark:text-neutral-400 flex-wrap pt-0.5">
                            {job.visa && (
                              <span className="font-bold text-blue-600 dark:text-blue-400">
                                비자: {job.visa}
                              </span>
                            )}
                            {job.salary && (
                              <span>급여: {job.salary}</span>
                            )}
                            {job.location && (
                              <span className="truncate max-w-[160px]">지역: {job.location}</span>
                            )}
                            {primaryContact && (
                              <span className="font-mono">연락처: {primaryContact}</span>
                            )}
                          </div>
                        </div>

                        <div className="shrink-0 flex items-center justify-end">
                          {isSelected ? (
                            <span className="px-3 py-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-100 dark:bg-emerald-900/60 rounded-xl flex items-center gap-1">
                              <CheckCircle2 size={13} />
                              연동중
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handleSelectJobCompany(job)}
                              className="px-3.5 py-1.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl transition-colors shadow-xs cursor-pointer"
                            >
                              이 회사로 연동
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
