import React, { useEffect, useMemo, useState } from 'react';
import { Check, Copy, MapPin, RotateCcw, Search, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { WorkContact } from '../types';
import {
  fetchLinkedJobAddress,
  fetchWorkContacts,
  subscribeWorkContactsCache,
} from '../services/workContactsService';
import {
  cleanTelHref,
  formatJurisdiction,
  matchWorkContactByAddress,
} from '../utils/immigrationJurisdictionUtils';
import { cn } from '../lib/utils';

interface JobCenterJurisdictionFieldProps {
  targetJobId?: string;
  targetJobCompany?: string;
  targetJobAddress?: string;
  targetJobLocation?: string;
  selectedJobCenterId?: string;
  disabled?: boolean;
  onChangeJobCenterId: (jobCenterId: string | undefined) => void;
}

export default function JobCenterJurisdictionField({
  targetJobId,
  targetJobCompany,
  targetJobAddress,
  targetJobLocation,
  selectedJobCenterId,
  disabled,
  onChangeJobCenterId,
}: JobCenterJurisdictionFieldProps) {
  const [contacts, setContacts] = useState<WorkContact[]>([]);
  const [fallbackAddress, setFallbackAddress] = useState<string>('');
  const [isPhoneModalOpen, setIsPhoneModalOpen] = useState<boolean>(false);
  const [isPickerOpen, setIsPickerOpen] = useState<boolean>(false);
  const [pickerSearch, setPickerSearch] = useState<string>('');
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);

  useEffect(() => {
    let mounted = true;
    const unsubscribe = subscribeWorkContactsCache((list) => {
      if (mounted) setContacts(list);
    });
    fetchWorkContacts()
      .then((list) => {
        if (mounted) setContacts(list);
      })
      .catch(() => {});

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, []);

  const directAddress = (targetJobAddress || '').trim();
  const normalizedJobId = (targetJobId || '').trim();
  const normalizedCompany = (targetJobCompany || '').trim();
  const hasLinkedCompany = Boolean(normalizedJobId || normalizedCompany);

  useEffect(() => {
    if (directAddress || !normalizedJobId) {
      setFallbackAddress('');
      return;
    }

    let cancelled = false;
    fetchLinkedJobAddress(normalizedJobId)
      .then((addr) => {
        if (!cancelled) {
          setFallbackAddress(addr);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setFallbackAddress('');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [directAddress, normalizedJobId]);

  const resolvedCompanyAddress =
    directAddress || fallbackAddress || (targetJobLocation || '').trim();

  const jobCenters = useMemo(
    () => contacts.filter((c) => c.category === 'jobcenter'),
    [contacts]
  );

  const isManual = Boolean(selectedJobCenterId);

  const manualCenter = useMemo(() => {
    if (!selectedJobCenterId) return null;
    return jobCenters.find((c) => c.id === selectedJobCenterId) || null;
  }, [jobCenters, selectedJobCenterId]);

  const autoMatch = useMemo(
    () =>
      matchWorkContactByAddress(
        resolvedCompanyAddress,
        jobCenters,
        'jobcenter'
      ),
    [resolvedCompanyAddress, jobCenters]
  );

  const displayedCenter: WorkContact | null = isManual
    ? manualCenter
    : autoMatch.office;

  const filteredPickerCenters = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    if (!q) return jobCenters;
    return jobCenters.filter((c) => {
      const hay = [
        c.organizationName || '',
        c.department || '',
        c.address || '',
        ...(c.jurisdictions || []).map((j) => formatJurisdiction(j)),
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [jobCenters, pickerSearch]);

  const handleCopyPhone = async (number: string, idx: number) => {
    try {
      await navigator.clipboard.writeText(number);
      setCopiedIdx(idx);
      window.setTimeout(() => {
        setCopiedIdx((prev) => (prev === idx ? null : prev));
      }, 1500);
    } catch {}
  };

  return (
    <div className="space-y-1">
      {/* Label Row */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="text-xs font-bold text-neutral-500 dark:text-neutral-400 shrink-0">
            관할 고용센터
          </span>
          {normalizedCompany && (
            <span
              title={normalizedCompany}
              className="text-[11px] font-medium text-neutral-400 dark:text-neutral-500 truncate"
            >
              · {normalizedCompany}
            </span>
          )}
        </div>
        {!disabled && (
          <div className="flex items-center gap-2 shrink-0">
            {isManual && (
              <button
                type="button"
                onClick={() => onChangeJobCenterId(undefined)}
                className="text-[11px] font-medium text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 transition-colors cursor-pointer"
              >
                자동으로 되돌리기
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setPickerSearch('');
                setIsPickerOpen(true);
              }}
              className="text-[11px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
            >
              변경
            </button>
          </div>
        )}
      </div>

      {/* Center Box (same style as 관할 출입국) */}
      <div
        className={cn(
          'w-full min-h-[48px] px-3 py-1.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl flex flex-col justify-center',
          !displayedCenter &&
            !disabled &&
            'cursor-pointer hover:border-neutral-300 dark:hover:border-neutral-600'
        )}
        onClick={() => {
          if (!displayedCenter && !disabled) {
            setPickerSearch('');
            setIsPickerOpen(true);
          }
        }}
      >
        {displayedCenter ? (
          <>
            <div className="flex items-center min-w-0 leading-tight">
              <span className="text-sm font-bold text-neutral-900 dark:text-white truncate">
                {displayedCenter.organizationName}
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setCopiedIdx(null);
                  setIsPhoneModalOpen(true);
                }}
                title="고용센터 연락처 보기"
                aria-label={`${displayedCenter.organizationName} 연락처 보기`}
                className="inline-flex items-center justify-center shrink-0 -my-1.5 -mr-1.5 p-2 ml-0.5 text-blue-500 opacity-70 hover:opacity-100 transition-opacity cursor-pointer rounded-full"
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="12" cy="12" r="10" />
                  <path d="M15.8 14.3l-1.5-.6a.9.9 0 0 0-1 .2l-.6.7a7.5 7.5 0 0 1-3.3-3.3l.7-.6a.9.9 0 0 0 .2-1l-.6-1.5a.9.9 0 0 0-1-.5l-1.3.3a.9.9 0 0 0-.7.9c0 4.6 3.7 8.3 8.3 8.3a.9.9 0 0 0 .9-.7l.3-1.3a.9.9 0 0 0-.4-.9z" />
                </svg>
              </button>
            </div>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400 truncate leading-tight mt-0.5">
              {displayedCenter.address || '주소 미등록'}
            </p>
          </>
        ) : (
          <span className="text-sm text-neutral-400 dark:text-neutral-500 truncate">
            {hasLinkedCompany
              ? '선택해 주세요'
              : '구직자에 채용정보 회사를 연결해 주세요'}
          </span>
        )}
      </div>

      {/* Center Phone Numbers Modal */}
      <AnimatePresence>
        {isPhoneModalOpen && displayedCenter && (
          <div
            className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm"
            onClick={() => setIsPhoneModalOpen(false)}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-white dark:bg-neutral-900 w-full max-w-md rounded-3xl shadow-2xl border border-neutral-200 dark:border-neutral-800 overflow-hidden"
            >
              <div className="p-5 border-b border-neutral-100 dark:border-neutral-800 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-base font-bold text-neutral-900 dark:text-white">
                      {displayedCenter.organizationName}
                    </h3>
                    {displayedCenter.department && (
                      <span className="px-2 py-0.5 text-[11px] font-semibold rounded-md bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
                        {displayedCenter.department}
                      </span>
                    )}
                  </div>
                  {displayedCenter.address && (
                    <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1 flex items-start gap-1">
                      <MapPin size={12} className="shrink-0 mt-0.5" />
                      <span>{displayedCenter.address}</span>
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setIsPhoneModalOpen(false)}
                  className="p-1.5 text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="p-5 space-y-2 max-h-[60vh] overflow-y-auto">
                {displayedCenter.phones && displayedCenter.phones.length > 0 ? (
                  displayedCenter.phones.map((phone, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-neutral-50 dark:bg-neutral-800/80 border border-neutral-100 dark:border-neutral-700/60"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="text-[11px] font-semibold text-neutral-500 dark:text-neutral-400">
                          {phone.label || '대표전화'}
                        </div>
                        <a
                          href={`tel:${cleanTelHref(phone.number)}`}
                          className="md:hidden text-sm font-bold text-blue-600 dark:text-blue-400 underline decoration-blue-300"
                        >
                          {phone.number}
                        </a>
                        <div className="hidden md:block text-sm font-bold text-neutral-900 dark:text-white">
                          {phone.number}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopyPhone(phone.number, idx)}
                        className="px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-200 hover:border-blue-400 hover:text-blue-600 transition-colors inline-flex items-center gap-1 shrink-0 cursor-pointer"
                      >
                        {copiedIdx === idx ? (
                          <>
                            <Check size={13} className="text-emerald-500" />
                            <span>복사됨</span>
                          </>
                        ) : (
                          <>
                            <Copy size={13} />
                            <span>복사</span>
                          </>
                        )}
                      </button>
                    </div>
                  ))
                ) : (
                  <p className="text-sm text-center py-6 text-neutral-400">
                    등록된 연락처가 없습니다.
                  </p>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Manual Job Center Picker Modal */}
      <AnimatePresence>
        {isPickerOpen && (
          <div
            className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm"
            onClick={() => setIsPickerOpen(false)}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="bg-white dark:bg-neutral-900 w-full max-w-lg max-h-[85vh] rounded-3xl shadow-2xl border border-neutral-200 dark:border-neutral-800 flex flex-col overflow-hidden"
            >
              <div className="p-5 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between shrink-0">
                <h3 className="text-base font-bold text-neutral-900 dark:text-white">
                  관할 고용센터 선택
                </h3>
                <button
                  type="button"
                  onClick={() => setIsPickerOpen(false)}
                  className="p-1.5 text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full cursor-pointer"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="p-4 border-b border-neutral-100 dark:border-neutral-800 space-y-2.5 shrink-0">
                <div className="relative">
                  <Search
                    size={16}
                    className="absolute left-3.5 top-1/2 -translate-y-1/2 text-neutral-400"
                  />
                  <input
                    type="text"
                    value={pickerSearch}
                    onChange={(e) => setPickerSearch(e.target.value)}
                    placeholder="센터명, 주소, 관할구역 검색..."
                    className="w-full pl-9 pr-3 py-2.5 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl text-sm focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                  />
                </div>
                {isManual && (
                  <button
                    type="button"
                    onClick={() => {
                      onChangeJobCenterId(undefined);
                      setIsPickerOpen(false);
                    }}
                    className="w-full py-2 px-3 rounded-xl bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 text-xs font-bold text-neutral-700 dark:text-neutral-200 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <RotateCcw size={13} />
                    <span>
                      자동으로 되돌리기
                      {autoMatch.office
                        ? ` (${autoMatch.office.organizationName})`
                        : ''}
                    </span>
                  </button>
                )}
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-2">
                {filteredPickerCenters.length === 0 ? (
                  <div className="text-center py-10 text-xs text-neutral-400">
                    {jobCenters.length === 0
                      ? '업무연락처 > 고용센터 탭에 등록된 센터가 없습니다.'
                      : '검색 결과가 없습니다.'}
                  </div>
                ) : (
                  filteredPickerCenters.map((center) => {
                    const isCurrent = displayedCenter?.id === center.id;
                    return (
                      <button
                        key={center.id}
                        type="button"
                        onClick={() => {
                          onChangeJobCenterId(center.id);
                          setIsPickerOpen(false);
                        }}
                        className={cn(
                          'w-full text-left p-3.5 rounded-2xl border transition-all cursor-pointer',
                          isCurrent
                            ? 'bg-blue-50/70 dark:bg-blue-950/30 border-blue-400 dark:border-blue-700'
                            : 'bg-white dark:bg-neutral-800/60 border-neutral-200 dark:border-neutral-700 hover:border-blue-300 dark:hover:border-blue-700'
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-sm font-bold text-neutral-900 dark:text-white truncate">
                              {center.organizationName}
                            </span>
                            {center.department && (
                              <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-neutral-100 dark:bg-neutral-700 text-neutral-600 dark:text-neutral-300 shrink-0">
                                {center.department}
                              </span>
                            )}
                          </div>
                          {isCurrent && (
                            <Check size={15} className="text-blue-600 shrink-0" />
                          )}
                        </div>
                        {center.address && (
                          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1 truncate">
                            {center.address}
                          </p>
                        )}
                        {center.jurisdictions && center.jurisdictions.length > 0 && (
                          <p className="text-[11px] text-neutral-400 dark:text-neutral-500 mt-1 line-clamp-2">
                            관할:{' '}
                            {center.jurisdictions
                              .map((j) => formatJurisdiction(j))
                              .join(', ')}
                          </p>
                        )}
                      </button>
                    );
                  })
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
