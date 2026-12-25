import React, { useState } from 'react';
import { motion } from 'motion/react';
import { JobSearchInfo, Customer } from '../types';
import { cn } from '../lib/utils';
import { 
  GraduationCap, 
  Briefcase, 
  Heart, 
  Car, 
  Award, 
  Languages, 
  MapPin, 
  DollarSign, 
  Clock, 
  Utensils, 
  Home, 
  CalendarDays, 
  FileText,
  Plus,
  Trash2,
  KeyRound,
  CheckCircle2,
  Lock,
  Sparkles
} from 'lucide-react';
import { WorkChecklistUploadOcrModal } from './document-ocr/WorkChecklistUploadOcrModal';
import PeriodPickerField from './PeriodPickerField';

interface JobSearchInfoSectionProps {
  jobSearchInfo: JobSearchInfo | undefined;
  onChange: (info: JobSearchInfo) => void;
  isReadOnly: boolean;
  customerName?: string;
  checklistFile?: File | null;
  onChecklistFileChange?: (file: File | null) => void;
  customerData?: Record<string, any>;
  onApplyCustomerFields?: (fields: Record<string, any>) => void;
}

export const JobSearchInfoSection: React.FC<JobSearchInfoSectionProps> = ({
  jobSearchInfo,
  onChange,
  isReadOnly,
  customerName,
  checklistFile,
  onChecklistFileChange,
  customerData,
  onApplyCustomerFields
}) => {
  const [isChecklistOcrModalOpen, setIsChecklistOcrModalOpen] = useState(false);
  // Safe initializers
  const info = jobSearchInfo || {};
  const korean = info.koreanLevel || {};
  const prev1 = info.prevWorkplace1 || {};
  const prev2 = info.prevWorkplace2 || {};
  const prevWorkplaces = info.prevWorkplaces || [];
  const desired = info.desiredJobConditions || {};
  const meals = desired.mealsProvided || {};
  const holidays = desired.holidays || {};
  const careers = info.careers || [];
  const accounts = info.accounts || [];

  // Synchronize delegatorName with customerName
  React.useEffect(() => {
    if (customerName && info.delegatorName !== customerName && !isReadOnly) {
      onChange({
        ...info,
        delegatorName: customerName
      });
    }
  }, [customerName, info.delegatorName, isReadOnly]);

  // Update handlers
  const updateInfo = (updates: Partial<JobSearchInfo>) => {
    onChange({
      ...info,
      ...updates
    });
  };

  const updateKorean = (updates: Partial<NonNullable<JobSearchInfo['koreanLevel']>>) => {
    updateInfo({
      koreanLevel: {
        ...korean,
        ...updates
      }
    });
  };

  // Helper to synchronize careers with workplace inputs
  const getSyncedCareers = (
    currentCareers: any[],
    p1: any,
    pList: any[]
  ): any[] => {
    // 1. Keep manual careers (those without sourceId or whose sourceId is not matched in current structures)
    const manualCareers = currentCareers.filter(
      c => !c.sourceId || (c.sourceId !== 'prevWorkplace1' && !pList.some(p => p.id === c.sourceId))
    );

    const syncedList: any[] = [];

    // 2. Add/Update career for prevWorkplace1 (Section 03) if any info is present
    if (p1 && (p1.companyName || p1.jobRole || p1.startDate || p1.endDate)) {
      const existing = currentCareers.find(c => c.sourceId === 'prevWorkplace1');
      const startMonth = p1.startDate ? p1.startDate.substring(0, 7) : '';
      const endMonth = p1.endDate ? p1.endDate.substring(0, 7) : '';
      syncedList.push({
        id: existing?.id || 'career_prev1_' + Math.random().toString(36).substring(2),
        startDate: startMonth,
        endDate: endMonth,
        companyName: p1.companyName || '',
        jobRole: p1.jobRole || '',
        sourceId: 'prevWorkplace1'
      });
    }

    // 3. Add/Update career for prevWorkplaces (Section 04)
    pList.forEach(p => {
      if (p.companyName || p.jobRole || p.startDate || p.endDate) {
        const existing = currentCareers.find(c => c.sourceId === p.id);
        const startMonth = p.startDate ? p.startDate.substring(0, 7) : '';
        const endMonth = p.endDate ? p.endDate.substring(0, 7) : '';
        syncedList.push({
          id: existing?.id || 'career_prev_' + p.id,
          startDate: startMonth,
          endDate: endMonth,
          companyName: p.companyName || '',
          jobRole: p.jobRole || '',
          sourceId: p.id
        });
      }
    });

    return [...manualCareers, ...syncedList];
  };

  const updatePrev1 = (updates: Partial<NonNullable<JobSearchInfo['prevWorkplace1']>>) => {
    const updatedPrev1 = {
      ...prev1,
      ...updates
    };
    const syncedCareers = getSyncedCareers(careers, updatedPrev1, prevWorkplaces);
    updateInfo({
      prevWorkplace1: updatedPrev1,
      careers: syncedCareers
    });
  };

  const updatePrev2 = (updates: Partial<NonNullable<JobSearchInfo['prevWorkplace2']>>) => {
    updateInfo({
      prevWorkplace2: {
        ...prev2,
        ...updates
      }
    });
  };

  // Dynamic previous workplaces operations (Section 04)
  const addPrevWorkplace = () => {
    if (isReadOnly) return;
    const newId = crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substring(2);
    const newWorkplace = {
      id: newId,
      companyName: '',
      representative: '',
      jobRole: '',
      contact: '',
      startDate: '',
      endDate: '',
      salary: '',
      location: '',
      detailedAddress: ''
    };
    const updatedList = [...prevWorkplaces, newWorkplace];
    const syncedCareers = getSyncedCareers(careers, prev1, updatedList);
    updateInfo({
      prevWorkplaces: updatedList,
      careers: syncedCareers
    });
  };

  const removePrevWorkplace = (id: string) => {
    if (isReadOnly) return;
    const updatedList = prevWorkplaces.filter(p => p.id !== id);
    const syncedCareers = getSyncedCareers(careers, prev1, updatedList);
    updateInfo({
      prevWorkplaces: updatedList,
      careers: syncedCareers
    });
  };

  const updatePrevWorkplaceItem = (id: string, updates: Partial<any>) => {
    if (isReadOnly) return;
    const extendedUpdates: any = { ...updates };
    if (updates.representative !== undefined) extendedUpdates.ceo = updates.representative;
    if (updates.ceo !== undefined) extendedUpdates.representative = updates.ceo;
    if (updates.jobRole !== undefined) extendedUpdates.job = updates.jobRole;
    if (updates.job !== undefined) extendedUpdates.jobRole = updates.job;
    if (updates.location !== undefined) extendedUpdates.address = updates.location;
    if (updates.address !== undefined) extendedUpdates.location = updates.address;
    if (updates.detailedAddress !== undefined) extendedUpdates.detailAddress = updates.detailedAddress;
    if (updates.detailAddress !== undefined) extendedUpdates.detailedAddress = updates.detailAddress;
    if (updates.contact !== undefined) extendedUpdates.phone = updates.contact;
    if (updates.phone !== undefined) extendedUpdates.contact = updates.phone;

    const updatedList = prevWorkplaces.map(p => 
      p.id === id ? { ...p, ...extendedUpdates } : p
    );
    const syncedCareers = getSyncedCareers(careers, prev1, updatedList);
    updateInfo({
      prevWorkplaces: updatedList,
      careers: syncedCareers
    });
  };

  const updateDesired = (updates: Partial<NonNullable<JobSearchInfo['desiredJobConditions']>>) => {
    updateInfo({
      desiredJobConditions: {
        ...desired,
        ...updates
      }
    });
  };

  const updateMeals = (updates: Partial<NonNullable<NonNullable<JobSearchInfo['desiredJobConditions']>['mealsProvided']>>) => {
    updateDesired({
      mealsProvided: {
        ...meals,
        ...updates
      }
    });
  };

  const updateHolidays = (updates: Partial<NonNullable<NonNullable<JobSearchInfo['desiredJobConditions']>['holidays']>>) => {
    updateDesired({
      holidays: {
        ...holidays,
        ...updates
      }
    });
  };

  // Careers array operations
  const addCareer = () => {
    if (isReadOnly) return;
    const newCareer = {
      id: crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substring(2),
      startDate: '',
      endDate: '',
      companyName: '',
      jobRole: ''
    };
    updateInfo({
      careers: [...careers, newCareer]
    });
  };

  const removeCareer = (id: string) => {
    if (isReadOnly) return;
    updateInfo({
      careers: careers.filter(c => c.id !== id)
    });
  };

  const updateCareerItem = (id: string, field: string, value: string) => {
    if (isReadOnly) return;
    updateInfo({
      careers: careers.map(c => c.id === id ? { ...c, [field]: value } : c)
    });
  };

  // Accounts array operations
  const addAccount = () => {
    if (isReadOnly) return;
    const newAccount = {
      id: crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substring(2),
      title: '',
      username: '',
      password: ''
    };
    updateInfo({
      accounts: [...accounts, newAccount]
    });
  };

  const removeAccount = (id: string) => {
    if (isReadOnly) return;
    updateInfo({
      accounts: accounts.filter(a => a.id !== id)
    });
  };

  const updateAccountItem = (id: string, field: string, value: string) => {
    if (isReadOnly) return;
    updateInfo({
      accounts: accounts.map(a => a.id === id ? { ...a, [field]: value } : a)
    });
  };

  const inputClass = cn(
    "w-full p-3 bg-white dark:bg-neutral-800 border border-amber-200 dark:border-amber-800 rounded-xl focus:ring-2 focus:ring-amber-500 outline-none transition-all shadow-sm text-sm dark:text-white placeholder-neutral-400 dark:placeholder-neutral-500",
    isReadOnly && "opacity-70 bg-neutral-50 dark:bg-neutral-900/40 cursor-not-allowed"
  );

  const selectClass = cn(
    "w-full p-3 bg-white dark:bg-neutral-800 border border-amber-200 dark:border-amber-800 rounded-xl focus:ring-2 focus:ring-amber-500 outline-none transition-all shadow-sm text-sm dark:text-white cursor-pointer",
    isReadOnly && "opacity-70 bg-neutral-50 dark:bg-neutral-900/40 cursor-not-allowed"
  );

  return (
    <motion.div
      initial={{ opacity: 0, y: 15 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 15 }}
      transition={{ duration: 0.2 }}
      className="md:col-span-2 space-y-8"
    >
      {/* 01. 기본 인적 & 학력/자격 */}
      <div className="p-6 bg-amber-50/20 dark:bg-amber-900/5 rounded-3xl border border-amber-100/60 dark:border-amber-900/20 space-y-6">
        <div className="flex items-center justify-between pb-2 border-b border-amber-100/50 dark:border-amber-900/20">
          <div className="flex items-center gap-2">
            <span className="flex items-center justify-center w-6 h-6 rounded-full bg-amber-500 text-white text-xs font-bold">01</span>
            <h3 className="text-sm font-bold text-amber-800 dark:text-amber-400">
              기본정보
            </h3>
          </div>
          {!isReadOnly && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsChecklistOcrModalOpen(true)}
                className={cn(
                  "flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all shadow-sm cursor-pointer active:scale-95",
                  checklistFile
                    ? "text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-700/60 hover:bg-emerald-100 dark:hover:bg-emerald-900/60"
                    : "text-amber-800 dark:text-amber-200 bg-amber-100/90 dark:bg-amber-950/70 border border-amber-300 dark:border-amber-700/60 hover:bg-amber-200/90 dark:hover:bg-amber-900/70"
                )}
                title="체크리스트 업로드 및 정밀 인식"
              >
                <Plus size={13} className={checklistFile ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400"} />
                <span>체크리스트</span>
                <Sparkles size={12} className="text-amber-600 dark:text-amber-400 animate-pulse ml-0.5" />
              </button>
            </div>
          )}
        </div>

        {checklistFile && (
          <div className="flex items-center justify-between p-2.5 bg-white dark:bg-neutral-800 border border-emerald-200 dark:border-emerald-800/60 rounded-xl shadow-sm">
            <div className="flex items-center gap-2 overflow-hidden">
              <FileText size={14} className="text-emerald-500 shrink-0" />
              <span className="text-xs text-neutral-700 dark:text-neutral-200 truncate font-medium">
                선택된 체크리스트: <strong>{checklistFile.name}</strong>
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setIsChecklistOcrModalOpen(true)}
                className="px-2 py-1 text-[11px] font-bold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/40 border border-amber-200 dark:border-amber-800/40 rounded-lg flex items-center gap-1 transition-colors cursor-pointer"
              >
                <Sparkles size={11} /> 체크리스트 인식창 열기
              </button>
              {!isReadOnly && onChecklistFileChange && (
                <button
                  type="button"
                  onClick={() => onChecklistFileChange(null)}
                  className="p-1 text-neutral-400 hover:text-red-500 rounded transition-colors"
                  title="선택 해제"
                >
                  <Trash2 size={14} />
                </button>
              )}
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* Height (키) */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 uppercase ml-1">키 (Height)</label>
            <div className="relative">
              <input
                type="text"
                disabled={isReadOnly}
                placeholder="예: 175"
                className={cn(inputClass, "pr-10")}
                value={info.height || ''}
                onChange={(e) => updateInfo({ height: e.target.value })}
              />
              <span className="absolute right-3.5 top-3.5 text-xs font-bold text-neutral-400">cm</span>
            </div>
          </div>

          {/* Weight (몸무게) */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 uppercase ml-1">몸무게 (Weight)</label>
            <div className="relative">
              <input
                type="text"
                disabled={isReadOnly}
                placeholder="예: 70"
                className={cn(inputClass, "pr-10")}
                value={info.weight || ''}
                onChange={(e) => updateInfo({ weight: e.target.value })}
              />
              <span className="absolute right-3.5 top-3.5 text-xs font-bold text-neutral-400">kg</span>
            </div>
          </div>

          {/* Residence Period (국내 체류기간) */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 uppercase ml-1">국내 체류기간</label>
            <PeriodPickerField
              id="field-jobsearch-residence-period"
              value={info.residencePeriod || ''}
              onChange={(val) => updateInfo({ residencePeriod: val })}
              disabled={isReadOnly}
              startPlaceholder="시작일자"
              endPlaceholder="종료일자"
            />
          </div>

          {/* Desired Visa Type (희망 체류자격) */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 uppercase ml-1">희망 체류자격</label>
            <input
              type="text"
              disabled={isReadOnly}
              placeholder="예: E-7-4, E-7-4R"
              className={inputClass}
              value={info.desiredVisaType || ''}
              onChange={(e) => updateInfo({ desiredVisaType: e.target.value })}
            />
          </div>

          {/* Job Seek Expiry Date (구직기간 만료일) */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 uppercase ml-1">구직기간 만료일</label>
            <input
              type="date"
              disabled={isReadOnly}
              className={inputClass}
              value={info.jobSeekExpiryDate || customerData?.jobSeekExpiryDate || ''}
              onChange={(e) => {
                const val = e.target.value;
                updateInfo({ jobSeekExpiryDate: val });
                if (onApplyCustomerFields) {
                  onApplyCustomerFields({ jobSeekExpiryDate: val });
                }
              }}
            />
          </div>

          {/* Marital Status */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 uppercase ml-1">결혼 여부</label>
            <div className="flex gap-2">
              {(['single', 'married'] as const).map((status, sIdx) => (
                <button
                  key={`marital-${status}-${sIdx}`}
                  type="button"
                  disabled={isReadOnly}
                  onClick={() => updateInfo({ maritalStatus: status })}
                  className={cn(
                    "flex-1 p-3 rounded-xl border text-xs font-bold transition-all select-none",
                    info.maritalStatus === status
                      ? "bg-amber-500 text-white border-amber-500 shadow-sm"
                      : "bg-white dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 border-amber-200 dark:border-amber-800 hover:bg-amber-50/50 dark:hover:bg-amber-900/10"
                  )}
                >
                  {status === 'single' ? '미혼' : '기혼 (결혼)'}
                </button>
              ))}
            </div>
          </div>

          {/* Driver License */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 uppercase ml-1">국내 운전면허</label>
            <div className="flex gap-2">
              {(['yes', 'no'] as const).map((has, hIdx) => (
                <button
                  key={`driver-${has}-${hIdx}`}
                  type="button"
                  disabled={isReadOnly}
                  onClick={() => updateInfo({ hasDriverLicense: has })}
                  className={cn(
                    "flex-1 p-3 rounded-xl border text-xs font-bold transition-all select-none",
                    info.hasDriverLicense === has
                      ? "bg-amber-500 text-white border-amber-500 shadow-sm"
                      : "bg-white dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 border-amber-200 dark:border-amber-800 hover:bg-amber-50/50 dark:hover:bg-amber-900/10"
                  )}
                >
                  {has === 'yes' ? '유 (있음)' : '무 (없음)'}
                </button>
              ))}
            </div>
          </div>

          {/* Certifications */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 uppercase ml-1">자격증</label>
            <input
              type="text"
              disabled={isReadOnly}
              placeholder="보유 자격증 입력 (예: 컴퓨터활용능력, 용접 기능사 등)"
              className={inputClass}
              value={info.certifications || ''}
              onChange={(e) => updateInfo({ certifications: e.target.value })}
            />
          </div>

          {/* Education Level */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 uppercase ml-1">최종 학력</label>
            <select
              disabled={isReadOnly}
              className={selectClass}
              value={
                info.educationLevel === '고졸' ? 'high' :
                info.educationLevel === '전문학사' ? 'associate' :
                info.educationLevel === '학사' ? 'bachelor' :
                info.educationLevel === '석사' ? 'master' :
                info.educationLevel === '박사' ? 'doctor' :
                (info.educationLevel || '')
              }
              onChange={(e) => updateInfo({ educationLevel: e.target.value as any })}
            >
              <option value="">학력 선택</option>
              <option value="high">고졸</option>
              <option value="associate">전문학사</option>
              <option value="bachelor">학사 (대학교)</option>
              <option value="master">석사 (대학원)</option>
              <option value="doctor">박사 (대학원)</option>
            </select>
          </div>

          {/* Final School Name */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 uppercase ml-1">최종학교명</label>
            <input
              type="text"
              disabled={isReadOnly}
              placeholder="예: 국립자카르타대학교"
              className={inputClass}
              value={info.finalSchoolName || ''}
              onChange={(e) => updateInfo({ finalSchoolName: e.target.value })}
            />
          </div>
        </div>

        {/* Korean Ability Grid */}
        <div className="pt-4 border-t border-amber-100/50 dark:border-amber-900/20 space-y-4">
          <div className="flex items-center gap-1.5 text-xs font-bold text-amber-700 dark:text-amber-400">
            <Languages size={15} />
            <span>한국어 능력</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* TOPIK */}
            <div className="space-y-1.5">
              <label className="text-[10px] font-semibold text-neutral-500 dark:text-neutral-400 ml-1">TOPIK (한국어능력시험)</label>
              <div className="relative">
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  disabled={isReadOnly}
                  placeholder="예: 3"
                  className={cn(inputClass, "pr-8")}
                  value={korean.topik || ''}
                  onChange={(e) => updateKorean({ topik: e.target.value.replace(/[^0-9]/g, '') })}
                />
                <span className="absolute right-3.5 top-3.5 text-xs font-semibold text-neutral-400">급</span>
              </div>
            </div>

            {/* KIIP */}
            <div className="space-y-1.5">
              <label className="text-[10px] font-semibold text-neutral-500 dark:text-neutral-400 ml-1">사회통합프로그램 (KIIP)</label>
              <div className="relative">
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  disabled={isReadOnly}
                  placeholder="예: 4"
                  className={cn(inputClass, "pr-10")}
                  value={korean.kiip || ''}
                  onChange={(e) => updateKorean({ kiip: e.target.value.replace(/[^0-9]/g, '') })}
                />
                <span className="absolute right-3.5 top-3.5 text-xs font-semibold text-neutral-400">단계</span>
              </div>
            </div>

            {/* General Speaking Level */}
            <div className="space-y-1.5">
              <label className="text-[10px] font-semibold text-neutral-500 dark:text-neutral-400 ml-1">회화 능력</label>
              <div className="flex gap-1.5">
                {(['high', 'mid', 'low'] as const).map((lvl, lIdx) => (
                  <button
                    key={`korean-lvl-${lvl}-${lIdx}`}
                    type="button"
                    disabled={isReadOnly}
                    onClick={() => updateKorean({ general: lvl })}
                    className={cn(
                      "flex-1 py-3 text-xs font-bold rounded-xl border transition-all select-none",
                      korean.general === lvl
                        ? "bg-amber-500 text-white border-amber-500"
                        : "bg-white dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 border-amber-200 dark:border-amber-800 hover:bg-amber-50/50 dark:hover:bg-amber-900/10"
                    )}
                  >
                    {lvl === 'high' ? '상' : lvl === 'mid' ? '중' : '하'}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 02. 경력사항 (Dynamic list) */}
      <div className="p-6 bg-amber-50/20 dark:bg-amber-900/5 rounded-3xl border border-amber-100/60 dark:border-amber-900/20 space-y-4">
        <div className="flex items-center justify-between pb-2 border-b border-amber-100/50 dark:border-amber-900/20">
          <div className="flex items-center gap-2">
            <span className="flex items-center justify-center w-6 h-6 rounded-full bg-amber-500 text-white text-xs font-bold">02</span>
            <h3 className="text-sm font-bold text-amber-800 dark:text-amber-400">경력사항</h3>
          </div>
          {!isReadOnly && (
            <button
              type="button"
              onClick={addCareer}
              title="경력 추가"
              aria-label="경력 추가"
              className="flex items-center justify-center p-1.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors shadow-sm cursor-pointer shrink-0"
            >
              <Plus size={14} />
            </button>
          )}
        </div>

        {careers.length === 0 ? (
          <div className="py-6 text-center text-xs text-neutral-400 dark:text-neutral-500 font-medium">
            등록된 경력 정보가 없습니다. + 경력 추가 버튼을 누르면 이력을 작성할 수 있습니다.
          </div>
        ) : (
          <div className="space-y-4">
            {careers.map((career, cIdx) => {
              const isSynced = !!career.sourceId;
              return (
                <div 
                  key={career.id ? `${career.id}-${cIdx}` : `career-${cIdx}`} 
                  className={cn(
                    "grid grid-cols-1 md:grid-cols-12 gap-4 p-4 rounded-2xl border transition-all relative pt-8 md:pt-4",
                    isSynced 
                      ? "bg-amber-50/10 dark:bg-amber-950/5 border-amber-200/50 dark:border-amber-900/30" 
                      : "bg-white dark:bg-neutral-900/30 border-amber-100/50 dark:border-amber-900/20"
                  )}
                >
                  {isSynced && (
                    <span className="absolute top-2 right-4 flex items-center gap-1 bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300 text-[10px] font-bold px-2.5 py-0.5 rounded-full border border-amber-200/50 dark:border-amber-900/40">
                      <Lock size={10} />
                      {career.sourceId === 'prevWorkplace1' ? '직전 근무처 연동' : '이전 근무처 연동'}
                    </span>
                  )}
                  <div className="md:col-span-3 space-y-1">
                    <label className="text-[10px] font-semibold text-neutral-500 ml-1">시작월</label>
                    <input
                      type="month"
                      disabled={isReadOnly || isSynced}
                      className={inputClass}
                      value={career.startDate || ''}
                      onChange={(e) => updateCareerItem(career.id, 'startDate', e.target.value)}
                    />
                  </div>
                  <div className="md:col-span-3 space-y-1">
                    <label className="text-[10px] font-semibold text-neutral-500 ml-1">종료월</label>
                    <input
                      type="month"
                      disabled={isReadOnly || isSynced}
                      className={inputClass}
                      value={career.endDate || ''}
                      onChange={(e) => updateCareerItem(career.id, 'endDate', e.target.value)}
                    />
                  </div>
                  <div className="md:col-span-3 space-y-1">
                    <label className="text-[10px] font-semibold text-neutral-500 ml-1">회사명</label>
                    <input
                      type="text"
                      disabled={isReadOnly || isSynced}
                      placeholder="회사명 입력"
                      className={inputClass}
                      value={career.companyName || ''}
                      onChange={(e) => updateCareerItem(career.id, 'companyName', e.target.value)}
                    />
                  </div>
                  <div className="md:col-span-2 space-y-1">
                    <label className="text-[10px] font-semibold text-neutral-500 ml-1">직무</label>
                    <input
                      type="text"
                      disabled={isReadOnly || isSynced}
                      placeholder="직무 내용"
                      className={inputClass}
                      value={career.jobRole || ''}
                      onChange={(e) => updateCareerItem(career.id, 'jobRole', e.target.value)}
                    />
                  </div>
                  <div className="md:col-span-1 flex items-end justify-center pb-1">
                    {!isReadOnly && !isSynced && (
                      <button
                        type="button"
                        onClick={() => removeCareer(career.id)}
                        className="p-2 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/20 rounded-lg transition-all"
                        title="삭제"
                      >
                        <Trash2 size={16} />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 03. 직전 근무처 */}
      <div className="p-6 bg-amber-50/20 dark:bg-amber-900/5 rounded-3xl border border-amber-100/60 dark:border-amber-900/20 space-y-5">
        <div className="pb-2 border-b border-amber-100/50 dark:border-amber-900/20 flex items-center gap-2">
          <span className="flex items-center justify-center w-6 h-6 rounded-full bg-amber-500 text-white text-xs font-bold">03</span>
          <div>
            <h3 className="text-sm font-bold text-amber-800 dark:text-amber-400">직전 근무처</h3>
            <p className="text-[10px] text-neutral-400 mt-0.5">가장 최근에 근무한 회사 정보를 입력합니다.</p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 ml-1">회사명</label>
            <input
              type="text"
              disabled={isReadOnly}
              placeholder="회사명 입력"
              className={inputClass}
              value={prev1.companyName || ''}
              onChange={(e) => updatePrev1({ companyName: e.target.value })}
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 ml-1">대표자</label>
            <input
              type="text"
              disabled={isReadOnly}
              placeholder="대표자 성명"
              className={inputClass}
              value={prev1.representative || ''}
              onChange={(e) => updatePrev1({ representative: e.target.value })}
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 ml-1">직무</label>
            <input
              type="text"
              disabled={isReadOnly}
              placeholder="담당 업무"
              className={inputClass}
              value={prev1.jobRole || ''}
              onChange={(e) => updatePrev1({ jobRole: e.target.value })}
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 ml-1">연락처</label>
            <input
              type="text"
              disabled={isReadOnly}
              placeholder="010-0000-0000"
              className={inputClass}
              value={prev1.contact || ''}
              onChange={(e) => updatePrev1({ contact: e.target.value })}
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 ml-1">재직 기간</label>
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                disabled={isReadOnly}
                className={inputClass}
                value={prev1.startDate || ''}
                onChange={(e) => updatePrev1({ startDate: e.target.value })}
              />
              <span className="text-neutral-400 font-semibold">~</span>
              <input
                type="date"
                disabled={isReadOnly}
                className={inputClass}
                value={prev1.endDate || ''}
                onChange={(e) => updatePrev1({ endDate: e.target.value })}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 ml-1">급여 (월급)</label>
            <div className="relative">
              <input
                type="text"
                disabled={isReadOnly}
                placeholder="숫자만 입력"
                className={cn(inputClass, "pr-12")}
                value={prev1.salary || ''}
                onChange={(e) => updatePrev1({ salary: e.target.value })}
              />
              <span className="absolute right-3.5 top-3.5 text-xs font-bold text-neutral-400">만원</span>
            </div>
          </div>

          <div className="space-y-1.5 md:col-span-2">
            <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 ml-1">소재지 (주소)</label>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <input
                type="text"
                disabled={isReadOnly}
                placeholder="회사 주소 입력"
                className={inputClass}
                value={prev1.location || ''}
                onChange={(e) => updatePrev1({ location: e.target.value })}
              />
              <input
                type="text"
                disabled={isReadOnly}
                placeholder="상세주소 입력"
                className={inputClass}
                value={prev1.detailedAddress || ''}
                onChange={(e) => updatePrev1({ detailedAddress: e.target.value })}
              />
            </div>
          </div>
        </div>
      </div>

      {/* 04. 이전 근무처 */}
      <div className="p-6 bg-amber-50/20 dark:bg-amber-900/5 rounded-3xl border border-amber-100/60 dark:border-amber-900/20 space-y-5">
        <div className="pb-2 border-b border-amber-100/50 dark:border-amber-900/20 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="flex items-center justify-center w-6 h-6 rounded-full bg-amber-500 text-white text-xs font-bold">04</span>
            <div>
              <h3 className="text-sm font-bold text-amber-800 dark:text-amber-400">이전 근무처</h3>
              <p className="text-[10px] text-neutral-400 mt-0.5">직전 근무처 외에 추가적인 경력 정보를 입력합니다.</p>
            </div>
          </div>
          {!isReadOnly && (
            <button
              type="button"
              onClick={addPrevWorkplace}
              title="근무처 추가"
              aria-label="근무처 추가"
              className="flex items-center justify-center p-1.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors shadow-sm cursor-pointer shrink-0"
            >
              <Plus size={14} />
            </button>
          )}
        </div>

        {prevWorkplaces.length === 0 ? (
          <div className="py-8 text-center text-xs text-neutral-400 dark:text-neutral-500 font-medium">
            등록된 이전 근무처 정보가 없습니다. + 근무처 추가 버튼을 누르면 이력을 추가할 수 있습니다.
          </div>
        ) : (
          <div className="space-y-6">
            {prevWorkplaces.map((pw: any, index) => (
              <div 
                key={pw.id ? `${pw.id}-${index}` : `pw-${index}`} 
                className="p-5 bg-white dark:bg-neutral-900/30 rounded-2xl border border-amber-100/40 dark:border-amber-900/10 space-y-4 relative"
              >
                {!isReadOnly && (
                  <button
                    type="button"
                    onClick={() => removePrevWorkplace(pw.id)}
                    className="absolute top-4 right-4 p-2 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/20 rounded-lg transition-all"
                    title="근무처 삭제"
                  >
                    <Trash2 size={16} />
                  </button>
                )}
                
                <div className="text-xs font-bold text-amber-700 dark:text-amber-500 flex items-center gap-1">
                  <span>이전 근무처 #{index + 1}</span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 ml-1">회사명</label>
                    <input
                      type="text"
                      disabled={isReadOnly}
                      placeholder="회사명 입력"
                      className={inputClass}
                      value={pw.companyName || ''}
                      onChange={(e) => updatePrevWorkplaceItem(pw.id, { companyName: e.target.value })}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 ml-1">대표자</label>
                    <input
                      type="text"
                      disabled={isReadOnly}
                      placeholder="대표자 성명"
                      className={inputClass}
                      value={pw.representative || pw.ceo || ''}
                      onChange={(e) => updatePrevWorkplaceItem(pw.id, { representative: e.target.value })}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 ml-1">직무</label>
                    <input
                      type="text"
                      disabled={isReadOnly}
                      placeholder="담당 업무"
                      className={inputClass}
                      value={pw.jobRole || pw.job || ''}
                      onChange={(e) => updatePrevWorkplaceItem(pw.id, { jobRole: e.target.value })}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 ml-1">연락처</label>
                    <input
                      type="text"
                      disabled={isReadOnly}
                      placeholder="010-0000-0000"
                      className={inputClass}
                      value={pw.contact || pw.phone || ''}
                      onChange={(e) => updatePrevWorkplaceItem(pw.id, { contact: e.target.value })}
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 ml-1">재직 기간</label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="date"
                        disabled={isReadOnly}
                        className={inputClass}
                        value={pw.startDate || ''}
                        onChange={(e) => updatePrevWorkplaceItem(pw.id, { startDate: e.target.value })}
                      />
                      <span className="text-neutral-400 font-semibold">~</span>
                      <input
                        type="date"
                        disabled={isReadOnly}
                        className={inputClass}
                        value={pw.endDate || ''}
                        onChange={(e) => updatePrevWorkplaceItem(pw.id, { endDate: e.target.value })}
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 ml-1">급여 (월급)</label>
                    <div className="relative">
                      <input
                        type="text"
                        disabled={isReadOnly}
                        placeholder="숫자만 입력"
                        className={cn(inputClass, "pr-12")}
                        value={pw.salary || ''}
                        onChange={(e) => updatePrevWorkplaceItem(pw.id, { salary: e.target.value })}
                      />
                      <span className="absolute right-3.5 top-3.5 text-xs font-bold text-neutral-400">만원</span>
                    </div>
                  </div>

                  <div className="space-y-1.5 md:col-span-2">
                    <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 ml-1">소재지 (주소)</label>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <input
                        type="text"
                        disabled={isReadOnly}
                        placeholder="회사 주소 입력"
                        className={inputClass}
                        value={pw.location || pw.address || ''}
                        onChange={(e) => updatePrevWorkplaceItem(pw.id, { location: e.target.value })}
                      />
                      <input
                        type="text"
                        disabled={isReadOnly}
                        placeholder="상세주소 입력"
                        className={inputClass}
                        value={pw.detailedAddress || pw.detailAddress || ''}
                        onChange={(e) => updatePrevWorkplaceItem(pw.id, { detailedAddress: e.target.value })}
                      />
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 05. 근무처 희망조건 */}
      <div className="p-6 bg-amber-50/20 dark:bg-amber-900/5 rounded-3xl border border-amber-100/60 dark:border-amber-900/20 space-y-6">
        <div className="pb-2 border-b border-amber-100/50 dark:border-amber-900/20 flex items-center gap-2">
          <span className="flex items-center justify-center w-6 h-6 rounded-full bg-amber-500 text-white text-xs font-bold">05</span>
          <div>
            <h3 className="text-sm font-bold text-amber-800 dark:text-amber-400">근무처 희망조건</h3>
            <p className="text-[10px] text-neutral-400 mt-0.5">상담 시 우선순위를 확인할 수 있도록 구체적으로 기재합니다.</p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* Desired Occupation */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 ml-1">희망직종</label>
            <input
              type="text"
              disabled={isReadOnly}
              placeholder="예: 제조업, 금속 가공, 조선업 등"
              className={inputClass}
              value={desired.desiredJobType || ''}
              onChange={(e) => updateDesired({ desiredJobType: e.target.value })}
            />
          </div>

          {/* Desired Work Area */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 ml-1">근무지역</label>
            <input
              type="text"
              disabled={isReadOnly}
              placeholder="예: 경기도 안산, 경남 거제, 전남 영암 등"
              className={inputClass}
              value={desired.desiredWorkArea || ''}
              onChange={(e) => updateDesired({ desiredWorkArea: e.target.value })}
            />
          </div>

          {/* Desired Salary */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 ml-1">급여</label>
            <div className="relative">
              <input
                type="text"
                disabled={isReadOnly}
                placeholder="예: 300"
                className={cn(inputClass, "pr-12")}
                value={desired.desiredSalary || ''}
                onChange={(e) => updateDesired({ desiredSalary: e.target.value })}
              />
              <span className="absolute right-3.5 top-3.5 text-xs font-bold text-neutral-400">만원</span>
            </div>
          </div>

          {/* Desired Bonus */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 ml-1">상여금</label>
            <input
              type="text"
              disabled={isReadOnly}
              placeholder="예: 연 200% 또는 협의"
              className={inputClass}
              value={desired.desiredBonus || ''}
              onChange={(e) => updateDesired({ desiredBonus: e.target.value })}
            />
          </div>

          {/* Work Days Per Week */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 ml-1">희망 근무일수 (주)</label>
            <div className="relative">
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                disabled={isReadOnly}
                placeholder="예: 5"
                className={cn(inputClass, "pr-8")}
                value={desired.workDaysPerWeek || ''}
                onChange={(e) => updateDesired({ workDaysPerWeek: e.target.value.replace(/[^0-9]/g, '') })}
              />
              <span className="absolute right-3.5 top-3.5 text-xs font-bold text-neutral-400">일</span>
            </div>
          </div>

          {/* Working Hours */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 ml-1">근무시간</label>
            <div className="flex items-center gap-2">
              <input
                type="time"
                disabled={isReadOnly}
                className={cn(inputClass, "p-2")}
                value={desired.workingHoursStart || ''}
                onChange={(e) => updateDesired({ workingHoursStart: e.target.value })}
              />
              <span className="text-neutral-400 font-bold">~</span>
              <input
                type="time"
                disabled={isReadOnly}
                className={cn(inputClass, "p-2")}
                value={desired.workingHoursEnd || ''}
                onChange={(e) => updateDesired({ workingHoursEnd: e.target.value })}
              />
            </div>
          </div>

          {/* Day / Night Shift */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 ml-1">주간 / 야간</label>
            <div className="flex gap-2">
              {(['day', 'night', 'none'] as const).map((mode, mIdx) => (
                <button
                  key={`shift-mode-${mode}-${mIdx}`}
                  type="button"
                  disabled={isReadOnly}
                  onClick={() => updateDesired({ dayNightShift: mode })}
                  className={cn(
                    "flex-1 p-3 rounded-xl border text-xs font-bold transition-all select-none",
                    desired.dayNightShift === mode
                      ? "bg-amber-500 text-white border-amber-500"
                      : "bg-white dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 border-amber-200 dark:border-amber-800 hover:bg-amber-50/50 dark:hover:bg-amber-900/10"
                  )}
                >
                  {mode === 'day' ? '주간' : mode === 'night' ? '야간' : '관계없음'}
                </button>
              ))}
            </div>
          </div>

          {/* Rotation Shift */}
          <div className="space-y-1.5">
            <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 ml-1">교대근무</label>
            <div className="flex gap-2">
              {(['possible', 'impossible'] as const).map((opt, oIdx) => (
                <button
                  key={`rot-shift-${opt}-${oIdx}`}
                  type="button"
                  disabled={isReadOnly}
                  onClick={() => updateDesired({ rotationShift: opt })}
                  className={cn(
                    "flex-1 p-3 rounded-xl border text-xs font-bold transition-all select-none",
                    desired.rotationShift === opt
                      ? "bg-amber-500 text-white border-amber-500"
                      : "bg-white dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 border-amber-200 dark:border-amber-800 hover:bg-amber-50/50 dark:hover:bg-amber-900/10"
                  )}
                >
                  {opt === 'possible' ? '가능' : '불가'}
                </button>
              ))}
            </div>
          </div>

          {/* Meals Provided */}
          <div className="space-y-1.5 md:col-span-2">
            <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 ml-1 flex items-center gap-1">
              <Utensils size={13} />
              식사 제공 여부
            </label>
            <div className="grid grid-cols-3 gap-2 p-3.5 bg-white dark:bg-neutral-800/50 rounded-2xl border border-amber-100 dark:border-amber-800/40">
              {(['breakfast', 'lunch', 'dinner'] as const).map((meal, mIdx) => (
                <label 
                  key={`meal-opt-${meal}-${mIdx}`} 
                  className="flex items-center justify-center gap-2 py-2 px-3 rounded-xl border border-transparent hover:bg-amber-50/30 dark:hover:bg-neutral-800 cursor-pointer select-none font-bold text-xs text-neutral-600 dark:text-neutral-400"
                >
                  <input
                    type="checkbox"
                    disabled={isReadOnly}
                    checked={meals[meal] || false}
                    onChange={(e) => updateMeals({ [meal]: e.target.checked })}
                    className="w-4 h-4 rounded border-amber-300 dark:border-amber-700 text-amber-600 focus:ring-amber-500 cursor-pointer"
                  />
                  {meal === 'breakfast' ? '조식' : meal === 'lunch' ? '중식' : '석식'}
                </label>
              ))}
            </div>
          </div>

          {/* Dormitory Status */}
          <div className="space-y-1.5 md:col-span-2">
            <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 ml-1 flex items-center gap-1">
              <Home size={13} />
              기숙사 희망 여부
            </label>
            <div className="grid grid-cols-3 gap-2">
              {(['yes', 'no', 'none'] as const).map((dorm, dIdx) => (
                <button
                  key={`dorm-stat-${dorm}-${dIdx}`}
                  type="button"
                  disabled={isReadOnly}
                  onClick={() => updateDesired({ dormitoryStatus: dorm })}
                  className={cn(
                    "p-3 rounded-xl border text-xs font-bold transition-all select-none",
                    desired.dormitoryStatus === dorm
                      ? "bg-amber-500 text-white border-amber-500"
                      : "bg-white dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 border-amber-200 dark:border-amber-800 hover:bg-amber-50/50 dark:hover:bg-amber-900/10"
                  )}
                >
                  {dorm === 'yes' ? 'O (희망)' : dorm === 'no' ? 'X (불필요)' : '관계없음'}
                </button>
              ))}
            </div>
          </div>

          {/* Holidays */}
          <div className="md:col-span-2 space-y-3 pt-2 border-t border-amber-100/50 dark:border-amber-900/20">
            <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 ml-1 flex items-center gap-1">
              <CalendarDays size={13} />
              휴일 희망 사항
            </label>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 bg-white dark:bg-neutral-800/40 rounded-2xl border border-amber-100 dark:border-amber-800/30">
              {/* Regular holidays */}
              <div className="space-y-2">
                <div className="text-[10px] font-bold text-neutral-400 ml-1 mb-1">정기 휴일</div>
                
                <label className="flex items-center gap-2 text-xs text-neutral-600 dark:text-neutral-400 cursor-pointer select-none font-semibold">
                  <input
                    type="checkbox"
                    disabled={isReadOnly}
                    checked={holidays.sunday || false}
                    onChange={(e) => updateHolidays({ sunday: e.target.checked })}
                    className="w-4 h-4 rounded border-amber-300 dark:border-amber-700 text-amber-600 focus:ring-amber-500 cursor-pointer"
                  />
                  일요일
                </label>

                <label className="flex items-center gap-2 text-xs text-neutral-600 dark:text-neutral-400 cursor-pointer select-none font-semibold">
                  <input
                    type="checkbox"
                    disabled={isReadOnly}
                    checked={holidays.weeklySaturday || false}
                    onChange={(e) => updateHolidays({ weeklySaturday: e.target.checked })}
                    className="w-4 h-4 rounded border-amber-300 dark:border-amber-700 text-amber-600 focus:ring-amber-500 cursor-pointer"
                  />
                  매주 토요일
                </label>

                <label className="flex items-center gap-2 text-xs text-neutral-600 dark:text-neutral-400 cursor-pointer select-none font-semibold">
                  <input
                    type="checkbox"
                    disabled={isReadOnly}
                    checked={holidays.biweeklySaturday || false}
                    onChange={(e) => updateHolidays({ biweeklySaturday: e.target.checked })}
                    className="w-4 h-4 rounded border-amber-300 dark:border-amber-700 text-amber-600 focus:ring-amber-500 cursor-pointer"
                  />
                  격주 토요일
                </label>
              </div>

              {/* Public holidays */}
              <div className="space-y-3 border-t md:border-t-0 md:border-l border-amber-100/50 dark:border-amber-900/20 pt-3 md:pt-0 md:pl-4">
                <div className="text-[10px] font-bold text-neutral-400 ml-1 mb-1">공휴일</div>
                
                <div className="flex flex-col gap-2">
                  <label className="flex items-center gap-2 text-xs text-neutral-600 dark:text-neutral-400 cursor-pointer select-none font-semibold">
                    <input
                      type="checkbox"
                      disabled={isReadOnly}
                      checked={holidays.holiday || false}
                      onChange={(e) => updateHolidays({ holiday: e.target.checked })}
                      className="w-4 h-4 rounded border-amber-300 dark:border-amber-700 text-amber-600 focus:ring-amber-500 cursor-pointer"
                    />
                    공휴일 휴무 적용
                  </label>

                  {holidays.holiday && (
                    <div className="flex gap-1.5 pl-6">
                      {(['paid', 'unpaid'] as const).map((type, tIdx) => (
                        <button
                          key={`holiday-type-${type}-${tIdx}`}
                          type="button"
                          disabled={isReadOnly}
                          onClick={() => updateHolidays({ holidayType: type })}
                          className={cn(
                            "px-3 py-1 text-[10px] font-bold rounded-lg border transition-all select-none",
                            holidays.holidayType === type
                              ? "bg-amber-500 text-white border-amber-500"
                              : "bg-white dark:bg-neutral-800 text-neutral-500 border-amber-200 dark:border-amber-800 hover:bg-amber-50/50"
                          )}
                        >
                          {type === 'paid' ? '유급 휴일' : '무급 휴일'}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Other Holiday Conditions */}
          <div className="space-y-1.5 md:col-span-2">
            <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 ml-1">기타 휴일</label>
            <input
              type="text"
              disabled={isReadOnly}
              placeholder="기타 희망 휴일 조건을 입력해 주세요."
              className={inputClass}
              value={holidays.other || ''}
              onChange={(e) => updateHolidays({ other: e.target.value })}
            />
          </div>
        </div>
      </div>

      {/* 07. 특이사항 & 계정 연동 & 동의서 */}
      <div className="p-6 bg-amber-50/20 dark:bg-amber-900/5 rounded-3xl border border-amber-100/60 dark:border-amber-900/20 space-y-6">
        <div className="pb-2 border-b border-amber-100/50 dark:border-amber-900/20 flex items-center gap-2">
          <span className="flex items-center justify-center w-6 h-6 rounded-full bg-amber-500 text-white text-xs font-bold">07</span>
          <div>
            <h3 className="text-sm font-bold text-amber-800 dark:text-amber-400">특이사항</h3>
            <p className="text-[10px] text-neutral-400 mt-0.5">상담 참고사항과 구직상담 대행 동의를 기록합니다.</p>
          </div>
        </div>

        {/* Special Notes */}
        <div className="space-y-1.5">
          <label className="text-[11px] font-bold text-amber-600 dark:text-amber-500 ml-1">특이사항</label>
          <textarea
            disabled={isReadOnly}
            rows={4}
            placeholder="상담 시 참고할 내용을 입력하세요."
            className={cn(inputClass, "resize-none")}
            value={info.specialNotes || ''}
            onChange={(e) => updateInfo({ specialNotes: e.target.value })}
          />
        </div>

        {/* Accounts Integration Section */}
        <div className="space-y-4 pt-4 border-t border-amber-100/50 dark:border-amber-900/20">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs font-bold text-amber-700 dark:text-amber-400">
              <KeyRound size={15} />
              <span>계정 정보</span>
            </div>
            {!isReadOnly && (
              <button
                type="button"
                onClick={addAccount}
                title="계정 추가"
                aria-label="계정 추가"
                className="flex items-center justify-center p-1.5 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors shadow-sm cursor-pointer shrink-0"
              >
                <Plus size={14} />
              </button>
            )}
          </div>

          {accounts.length === 0 ? (
            <div className="py-4 text-center text-[11px] text-neutral-400 dark:text-neutral-500 font-semibold">
              등록된 계정이 없습니다. (예: EPS, 하이코리아 등 회원 정보 기재 가능)
            </div>
          ) : (
            <div className="space-y-3">
              {accounts.map((account, aIdx) => (
                <div 
                  key={account.id ? `${account.id}-${aIdx}` : `acc-${aIdx}`} 
                  className="grid grid-cols-1 md:grid-cols-12 gap-3 p-3.5 bg-white dark:bg-neutral-900/30 rounded-2xl border border-amber-100/40"
                >
                  <div className="md:col-span-4 space-y-1">
                    <label className="text-[10px] font-bold text-neutral-400 ml-1">구분</label>
                    <input
                      type="text"
                      disabled={isReadOnly}
                      placeholder="예: EPS, 하이코리아"
                      className={inputClass}
                      value={account.title || ''}
                      onChange={(e) => updateAccountItem(account.id, 'title', e.target.value)}
                    />
                  </div>
                  <div className="md:col-span-4 space-y-1">
                    <label className="text-[10px] font-bold text-neutral-400 ml-1">아이디</label>
                    <input
                      type="text"
                      disabled={isReadOnly}
                      placeholder="아이디"
                      className={inputClass}
                      value={account.username || ''}
                      onChange={(e) => updateAccountItem(account.id, 'username', e.target.value)}
                    />
                  </div>
                  <div className="md:col-span-3 space-y-1">
                    <label className="text-[10px] font-bold text-neutral-400 ml-1">비밀번호</label>
                    <div className="relative">
                      <input
                        type="text"
                        disabled={isReadOnly}
                        placeholder="비밀번호"
                        className={cn(inputClass, "pr-8")}
                        value={account.password || ''}
                        onChange={(e) => updateAccountItem(account.id, 'password', e.target.value)}
                      />
                      <span className="absolute right-3 top-3.5 text-neutral-400">
                        <Lock size={14} />
                      </span>
                    </div>
                  </div>
                  <div className="md:col-span-1 flex items-end justify-center pb-1">
                    {!isReadOnly && (
                      <button
                        type="button"
                        onClick={() => removeAccount(account.id)}
                        className="p-2 text-rose-500 hover:bg-rose-50 rounded-lg transition-all"
                        title="삭제"
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Consent / Letter of Attorney Section */}
        <div className="p-4 bg-white dark:bg-neutral-800/60 rounded-2xl border border-amber-100 dark:border-amber-900/30 space-y-4 pt-4 mt-2">
          <p className="text-xs text-neutral-600 dark:text-neutral-400 leading-relaxed font-medium">
            본인은 기재내용이 정확함을 확인하며, 언어문제(통역)로 체류자격 변경신청 업무, 하이코리아 및 각종 구직사이트 회원가입 등의 절차를 통해 구직상담을 대행하여 줄 것을 위임·의뢰합니다.
          </p>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-3 border-t border-amber-50 dark:border-amber-900/20">
            <label className="flex items-center gap-2 text-xs font-bold text-amber-800 dark:text-amber-400 cursor-pointer select-none">
              <input
                disabled={isReadOnly}
                type="checkbox"
                checked={info.consent || false}
                onChange={(e) => updateInfo({ consent: e.target.checked })}
                className="w-4.5 h-4.5 rounded border-amber-300 dark:border-amber-700 text-amber-600 focus:ring-amber-500 cursor-pointer"
              />
              위 내용을 확인했으며 구직상담 대행에 동의합니다.
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            <div className="space-y-1">
              <label className="text-[10px] font-bold text-neutral-500 ml-1">위임일자</label>
              <input
                type="date"
                disabled={isReadOnly}
                className={inputClass}
                value={info.delegationDate || ''}
                onChange={(e) => updateInfo({ delegationDate: e.target.value })}
              />
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold text-neutral-500 ml-1">위임인(성명)</label>
              <input
                type="text"
                disabled={isReadOnly}
                placeholder="성명"
                className={inputClass}
                value={info.delegatorName || ''}
                onChange={(e) => updateInfo({ delegatorName: e.target.value })}
              />
            </div>
          </div>
        </div>
      </div>

      <WorkChecklistUploadOcrModal
        isOpen={isChecklistOcrModalOpen}
        onClose={() => setIsChecklistOcrModalOpen(false)}
        initialFile={checklistFile}
        customerData={customerData}
        jobSearchInfo={info as JobSearchInfo}
        onApply={({ customerUpdates, jobSearchInfoUpdates, file }) => {
          if (file && onChecklistFileChange) {
            onChecklistFileChange(file);
          }
          if (onApplyCustomerFields && Object.keys(customerUpdates).length > 0) {
            onApplyCustomerFields(customerUpdates);
          }
          onChange({
            ...info,
            ...jobSearchInfoUpdates,
          });
        }}
      />
    </motion.div>
  );
};
