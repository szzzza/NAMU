import { parseDate } from '../lib/utils';
import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, Save, Printer, Search, MapPin } from 'lucide-react';
import DatePicker, { registerLocale } from 'react-datepicker';
import { ko } from 'date-fns/locale/ko';
import DaumPostcodeEmbed from 'react-daum-postcode';
import { format } from 'date-fns';
import { IdentityGuarantor } from '../types';
import { formatPhoneNumber, cn } from '../lib/utils';

registerLocale('ko', ko);

interface IdentityGuarantorModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (data: IdentityGuarantor) => void;
  initialData?: IdentityGuarantor;
  isReadOnly?: boolean;
}

import SearchableSelect from './SearchableSelect';
import { useData } from '../contexts/DataContext';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkBreaks from 'remark-breaks';
import { escapeMarkdownLists } from '../lib/utils';

export default function IdentityGuarantorModal({ isOpen, onClose, onSave, initialData, isReadOnly }: IdentityGuarantorModalProps) {
  const { nationalities, badgeDescriptions } = useData();
  const [selectedDescriptionModal, setSelectedDescriptionModal] = useState<{ title: string, content: string } | null>(null);
  const [formData, setFormData] = useState<Partial<IdentityGuarantor>>(initialData || {
    name: '',
    nationality: '',
    gender: 'male',
    birthDate: '',
    passportNumber: '',
    contact: '',
    guaranteePeriodStart: '',
    guaranteePeriodEnd: '',
    address: '',
    zipCode: '',
    detailedAddress: '',
    relationship: '',
    workplace: '',
    workplaceAddress: '',
    workplaceZipCode: '',
    workplaceDetailedAddress: ''
  });

  React.useEffect(() => {
    if (isOpen) {
      setFormData(initialData || {
        name: '',
        nationality: '',
        gender: 'male',
        birthDate: '',
        passportNumber: '',
        contact: '',
        guaranteePeriodStart: '',
        guaranteePeriodEnd: '',
        address: '',
        zipCode: '',
        detailedAddress: '',
        relationship: '',
        workplace: '',
        workplaceAddress: '',
        workplaceZipCode: '',
        workplaceDetailedAddress: ''
      });
    }
  }, [isOpen, initialData]);

  const [showPostcode, setShowPostcode] = useState<'home' | 'work' | null>(null);

  const handlePostcodeComplete = (data: any) => {
    if (showPostcode === 'home') {
      setFormData({
        ...formData,
        address: data.address,
        zipCode: data.zonecode
      });
    } else if (showPostcode === 'work') {
      setFormData({
        ...formData,
        workplaceAddress: data.address,
        workplaceZipCode: data.zonecode
      });
    }
    setShowPostcode(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave(formData as IdentityGuarantor);
    onClose();
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
          <motion.div 
            initial={{ scale: 0.9, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.9, opacity: 0 }}
            className="bg-white dark:bg-neutral-900 w-full max-w-lg rounded-3xl shadow-2xl overflow-hidden border border-neutral-200 dark:border-neutral-800"
          >
            <div className="p-6 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between">
              <h3 className="text-xl font-bold dark:text-white">신원보증인 정보 {isReadOnly && '(조회)'}</h3>
              <div className="flex items-center gap-2">
                <button onClick={onClose} className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full dark:text-neutral-400"><X size={20} /></button>
              </div>
            </div>
            <form onSubmit={handleSubmit} className="p-6 space-y-4 max-h-[70vh] overflow-y-auto">
              <fieldset disabled={isReadOnly} className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">성명</label>
                  <input type="text" required className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white" value={formData.name || ''} onChange={(e) => setFormData({ ...formData, name: e.target.value })} />
                </div>
                <div className="space-y-2">
                  <div className="flex items-center gap-2 mb-2">
                    <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">
                      국적
                    </label>
                    {nationalities.find(n => n.name === (formData.nationality || ''))?.isTuberculosisRisk && (
                      <button
                        type="button"
                        onClick={() => {
                          if (badgeDescriptions['tuberculosisDescription']) {
                            setSelectedDescriptionModal({
                              title: '결핵진단서',
                              content: badgeDescriptions['tuberculosisDescription']
                            });
                          }
                        }}
                        className="cursor-pointer bg-emerald-100 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-400 text-[10px] px-2 py-0.5 rounded-full font-bold tracking-normal inline-block transition-colors hover:bg-emerald-200 dark:hover:bg-emerald-900/50"
                      >
                        결핵진단서
                      </button>
                    )}
                    {nationalities.find(n => n.name === (formData.nationality || ''))?.isHighRisk && (
                      <button
                        type="button"
                        onClick={() => {
                          if (badgeDescriptions['highRiskDescription']) {
                            setSelectedDescriptionModal({
                              title: '불법체류 다발국가',
                              content: badgeDescriptions['highRiskDescription']
                            });
                          }
                        }}
                        className="cursor-pointer bg-red-100 text-red-600 dark:bg-red-900/30 dark:text-red-400 text-[10px] px-2 py-0.5 rounded-full font-bold tracking-normal inline-block transition-colors hover:bg-red-200 dark:hover:bg-red-900/50"
                      >
                        불법체류 다발국가
                      </button>
                    )}
                    {nationalities.find(n => n.name === (formData.nationality || ''))?.isApostille && (
                      <button
                        type="button"
                        onClick={() => {
                          if (badgeDescriptions['apostilleDescription']) {
                            setSelectedDescriptionModal({
                              title: '아포스티유',
                              content: badgeDescriptions['apostilleDescription']
                            });
                          }
                        }}
                        className="cursor-pointer bg-purple-100 text-purple-600 dark:bg-purple-900/30 dark:text-purple-400 text-[10px] px-2 py-0.5 rounded-full font-bold tracking-normal inline-block transition-colors hover:bg-purple-200 dark:hover:bg-purple-900/50"
                      >
                        아포스티유 국가
                      </button>
                    )}
                  </div>
                  <div className={cn("grid gap-2", (!nationalities.some(n => n.name === (formData.nationality || '')) && formData.nationality !== '') ? "grid-cols-2" : "grid-cols-1")}>
                    <SearchableSelect
                      options={[
                        ...nationalities.map(n => ({ value: n.name, label: n.englishName ? `${n.name}(${n.englishName})` : n.name })),
                        { value: '기타', label: '기타' }
                      ]}
                      value={(nationalities.some(n => n.name === (formData.nationality || ''))) ? (formData.nationality || '') : (formData.nationality ? '기타' : '')}
                      onChange={(val) => {
                        setFormData({ ...formData, nationality: val === '기타' ? '기타' : val });
                      }}
                      disabled={isReadOnly}
                      placeholder="국적 검색 또는 선택"
                    />
                    {(!nationalities.some(n => n.name === (formData.nationality || '')) && formData.nationality !== '') && (
                      <input 
                        type="text" 
                        required 
                        className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white" 
                        value={formData.nationality === '기타' ? '' : (formData.nationality || '')} 
                        onChange={(e) => setFormData({ ...formData, nationality: e.target.value })} 
                        disabled={isReadOnly}
                        placeholder="국적 입력"
                      />
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">성별</label>
                  <select className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white" value={formData.gender} onChange={(e) => setFormData({ ...formData, gender: e.target.value as 'male' | 'female' })}>
                    <option value="male">남성</option>
                    <option value="female">여성</option>
                  </select>
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">연락처</label>
                  <input 
                    type="text" 
                    required 
                    className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white" 
                    value={formData.contact || ''} 
                    onChange={(e) => setFormData({ ...formData, contact: formatPhoneNumber(e.target.value) })} 
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">생년월일</label>
                  <DatePicker
                    selected={parseDate(formData.birthDate)}
                    onChange={(date) => setFormData({ ...formData, birthDate: date ? format(date, 'yyyy-MM-dd') : '' })}
                    dateFormat="yyyy-MM-dd"
                    locale="ko"
                    placeholderText="날짜 선택"
                    className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                    showYearDropdown
                    showMonthDropdown
                    dropdownMode="select"
                    yearDropdownItemNumber={100}
                    scrollableYearDropdown
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">여권번호</label>
                  <input type="text" className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white" value={formData.passportNumber || ''} onChange={(e) => setFormData({ ...formData, passportNumber: e.target.value })} />
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">신원보증기간</label>
                <div className="flex gap-2">
                  <div className="flex-1">
                    <DatePicker
                      selected={parseDate(formData.guaranteePeriodStart)}
                      onChange={(date) => setFormData({ ...formData, guaranteePeriodStart: date ? format(date, 'yyyy-MM-dd') : '' })}
                      dateFormat="yyyy-MM-dd"
                      locale="ko"
                      placeholderText="시작일"
                      showYearDropdown
                      showMonthDropdown
                      dropdownMode="select"
                      yearDropdownItemNumber={100}
                      scrollableYearDropdown
                      className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                    />
                  </div>
                  <span className="self-center">~</span>
                  <div className="flex-1">
                    <DatePicker
                      selected={parseDate(formData.guaranteePeriodEnd)}
                      onChange={(date) => setFormData({ ...formData, guaranteePeriodEnd: date ? format(date, 'yyyy-MM-dd') : '' })}
                      dateFormat="yyyy-MM-dd"
                      locale="ko"
                      placeholderText="종료일"
                      showYearDropdown
                      showMonthDropdown
                      dropdownMode="select"
                      yearDropdownItemNumber={100}
                      scrollableYearDropdown
                      className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">주소</label>
                <div className="flex gap-2">
                  <input 
                    type="text" 
                    readOnly 
                    placeholder="우편번호"
                    className="w-24 p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl outline-none dark:text-white" 
                    value={formData.zipCode || ''} 
                  />
                  <button 
                    type="button"
                    onClick={() => setShowPostcode('home')}
                    className="px-4 bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 rounded-xl hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-all flex items-center gap-2"
                  >
                    <Search size={16} />
                    검색
                  </button>
                </div>
                <input 
                  type="text" 
                  readOnly 
                  placeholder="기본 주소"
                  className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl outline-none dark:text-white" 
                  value={formData.address || ''} 
                />
                <input 
                  type="text" 
                  placeholder="상세 주소"
                  className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white" 
                  value={formData.detailedAddress || ''} 
                  onChange={(e) => setFormData({ ...formData, detailedAddress: e.target.value })}
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">피보증인과의 관계</label>
                  <input type="text" required className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white" value={formData.relationship || ''} onChange={(e) => setFormData({ ...formData, relationship: e.target.value })} />
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">근무처</label>
                  <input type="text" required className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white" value={formData.workplace || ''} onChange={(e) => setFormData({ ...formData, workplace: e.target.value })} />
                </div>
              </div>

              <div className="space-y-2">
                <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">근무처 주소</label>
                <div className="flex gap-2">
                  <input 
                    type="text" 
                    readOnly 
                    placeholder="우편번호"
                    className="w-24 p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl outline-none dark:text-white" 
                    value={formData.workplaceZipCode || ''} 
                  />
                  <button 
                    type="button"
                    onClick={() => setShowPostcode('work')}
                    className="px-4 bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 rounded-xl hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-all flex items-center gap-2"
                  >
                    <Search size={16} />
                    검색
                  </button>
                </div>
                <input 
                  type="text" 
                  readOnly 
                  placeholder="기본 주소"
                  className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl outline-none dark:text-white" 
                  value={formData.workplaceAddress || ''} 
                />
                <input 
                  type="text" 
                  placeholder="상세 주소"
                  className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white" 
                  value={formData.workplaceDetailedAddress || ''} 
                  onChange={(e) => setFormData({ ...formData, workplaceDetailedAddress: e.target.value })}
                />
              </div>

              </fieldset>

              <div className="flex gap-3 pt-4">
                <button 
                  type="button" 
                  onClick={() => window.print()} 
                  className="flex-1 bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 font-bold py-4 rounded-2xl flex items-center justify-center gap-2 hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-all"
                >
                  <Printer size={20} />
                  출력
                </button>
                {!isReadOnly && (
                  <button type="submit" className="flex-[2] bg-blue-600 text-white font-bold py-4 rounded-2xl flex items-center justify-center gap-2 hover:bg-blue-700 transition-all">
                    <Save size={20} />
                    저장
                  </button>
                )}
              </div>
            </form>

            <AnimatePresence>
              {showPostcode && (
                <div className="fixed inset-0 z-[130] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm">
                  <motion.div
                    initial={{ scale: 0.9, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    exit={{ scale: 0.9, opacity: 0 }}
                    className="bg-white dark:bg-neutral-900 w-full max-w-md rounded-3xl overflow-hidden shadow-2xl"
                  >
                    <div className="p-4 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between">
                      <h4 className="font-bold dark:text-white">주소 검색</h4>
                      <button onClick={() => setShowPostcode(null)} className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full dark:text-neutral-400"><X size={20} /></button>
                    </div>
                    <div className="p-4">
                      <DaumPostcodeEmbed onComplete={handlePostcodeComplete} />
                    </div>
                  </motion.div>
                </div>
              )}
            </AnimatePresence>

            <AnimatePresence>
              {selectedDescriptionModal && (
                <div className="fixed inset-0 z-[140] flex items-center justify-center p-4">
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    onClick={() => setSelectedDescriptionModal(null)}
                    className="absolute inset-0 bg-black/60 backdrop-blur-sm"
                  />
                  <motion.div
                    initial={{ opacity: 0, scale: 0.95, y: 20 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.95, y: 20 }}
                    className="relative w-full max-w-2xl bg-white dark:bg-neutral-900 rounded-2xl shadow-xl overflow-hidden max-h-[90vh] flex flex-col"
                  >
                    <div className="p-4 sm:p-6 border-b border-neutral-100 dark:border-neutral-800 flex items-center justify-between">
                      <h3 className="text-lg font-bold text-neutral-900 dark:text-white">
                        {selectedDescriptionModal.title}
                      </h3>
                      <button
                        onClick={() => setSelectedDescriptionModal(null)}
                        className="p-2 text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg transition-colors"
                      >
                        <X size={20} />
                      </button>
                    </div>
                    <div className="p-4 sm:p-6 overflow-y-auto custom-scrollbar">
                      <div className="prose prose-sm sm:prose-base dark:prose-invert max-w-none prose-headings:text-neutral-800 dark:prose-headings:text-neutral-200 prose-p:text-neutral-600 dark:prose-p:text-neutral-400 prose-strong:text-neutral-900 dark:prose-strong:text-white prose-li:text-neutral-600 dark:prose-li:text-neutral-400">
                        <Markdown
                          remarkPlugins={[
                            [remarkGfm, { singleTilde: false }],
                            remarkBreaks,
                          ]}
                          components={{
                            a: ({ node, ...props }) => (
                              <a
                                {...props}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-gray-500 dark:text-gray-400 font-bold no-underline hover:text-black dark:hover:text-white"
                              />
                            ),
                          }}
                        >
                          {escapeMarkdownLists(selectedDescriptionModal.content)}
                        </Markdown>
                      </div>
                    </div>
                  </motion.div>
                </div>
              )}
            </AnimatePresence>

          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
