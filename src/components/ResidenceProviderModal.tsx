import { parseDate } from '../lib/utils';
import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, Save, Printer, ChevronLeft, Download, Info } from 'lucide-react';
import DatePicker, { registerLocale } from 'react-datepicker';
import { ko } from 'date-fns/locale/ko';
import { format } from 'date-fns';
import { ResidenceProvider, UserProfile } from '../types';
import { formatPhoneNumber, formatRegistrationNumber, cn } from '../lib/utils';
import SearchableSelect from './SearchableSelect';
import { useData } from '../contexts/DataContext';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkBreaks from 'remark-breaks';
import { escapeMarkdownLists } from '../lib/utils';
import { PDFDocument, rgb } from 'pdf-lib';
import { renderPdfMappings } from '../utils/renderPdfMappings';
import { residenceProviderMapping } from '../config/pdfMappings/residenceProviderMapping';
import { resolveProductionPdfSource } from '../services/productionPdfTemplateService';
import { resolveProductionPdfMapping } from '../services/pdfTemplateMappingService';
import { openDocumentPreview } from '../utils/documentPreviewStore';
import {
  STAMP_NONE_VALUE,
  StaffStampMap,
  canSelectAnyStaffStamp,
  injectAssigneeStampIfAvailable,
  loadAccessibleStaffStamps,
  resolveDefaultStampOwnerUid,
  templateHasAssigneeStampMapping,
} from '../services/staffStampService';
import { StaffStampSelectorBanner } from './StaffStampSelectorBanner';
import {
  listStaffTemplatePdfs,
  stripOfficeAndAgentFieldsForStaffPdf,
} from '../services/staffTemplatePdfService';
import fontkit from '@pdf-lib/fontkit';
import { embedKoreanFont } from '../utils/pdfFontLoader';
import { Buffer } from 'buffer';
import { Document, Page, pdfjs } from 'react-pdf';

registerLocale('ko', ko);

pdfjs.GlobalWorkerOptions.workerSrc = `//unpkg.com/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`;

interface ResidenceProviderModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (data: ResidenceProvider) => void;
  initialData?: ResidenceProvider;
  profile?: UserProfile;
  assignedStaffId?: string;
  assignedStaffName?: string;
}

export default function ResidenceProviderModal({
  isOpen,
  onClose,
  onSave,
  initialData,
  profile,
  assignedStaffId,
  assignedStaffName,
}: ResidenceProviderModalProps) {
  const { nationalities, badgeDescriptions, users } = useData();
  const [selectedDescriptionModal, setSelectedDescriptionModal] = useState<{ title: string, content: string } | null>(null);
  const [step, setStep] = useState(1);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [pdfBlob, setPdfBlob] = useState<Blob | null>(null);
  const [pdfSourceType, setPdfSourceType] = useState<'writable_pdf' | 'built_in' | null>(null);
  const [pdfFallbackReason, setPdfFallbackReason] = useState<string | null>(null);
  const [coordSourceType, setCoordSourceType] = useState<'version' | 'published' | 'built_in' | null>(null);
  const [coordVersion, setCoordVersion] = useState<number | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [staffStamps, setStaffStamps] = useState<StaffStampMap>({});
  const [isLoadingStamps, setIsLoadingStamps] = useState(false);
  const [hasStampField, setHasStampField] = useState(false);
  const [selectedStampOwnerUid, setSelectedStampOwnerUid] = useState<string>(STAMP_NONE_VALUE);

  const [formData, setFormData] = useState<Partial<ResidenceProvider>>(initialData || {
    name: '',
    nationality: '',
    gender: 'male',
    registrationNumber: '',
    contact: '',
    relationship: 'relative',
    ownershipType: 'self',
    housingType: 'house',
    providerDate: '',
    foreignerName: '',
    foreignerRegistrationNumber: '',
    foreignerNationality: '',
    foreignerContact: '',
    foreignerAddress: '',
    companyName: ''
  });

  useEffect(() => {
    if (isOpen) {
      setStep(1);
      setPdfUrl(null);
      setPdfBlob(null);
      
      setFormData(initialData || {
        name: '',
        nationality: '',
        gender: 'male',
        registrationNumber: '',
        contact: '',
        relationship: 'relative',
        ownershipType: 'self',
        housingType: 'house',
        providerDate: '',
        foreignerName: '',
        foreignerRegistrationNumber: '',
        foreignerNationality: '',
        foreignerContact: '',
        foreignerAddress: '',
        companyName: ''
      });
      setSelectedStampOwnerUid(
        resolveDefaultStampOwnerUid({
          profile,
          assignedStaffId,
        })
      );
    }
  }, [isOpen, initialData, profile, assignedStaffId]);

  const [staffPdfUids, setStaffPdfUids] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setIsLoadingStamps(true);
    Promise.all([
      profile ? loadAccessibleStaffStamps(profile) : Promise.resolve({}),
      resolveProductionPdfMapping("residence_provider"),
      listStaffTemplatePdfs("residence_provider"),
    ])
      .then(([stamps, mappingResult, staffPdfs]) => {
        if (cancelled) return;
        setStaffStamps(stamps);
        setStaffPdfUids(new Set(Object.keys(staffPdfs || {})));
        setHasStampField(templateHasAssigneeStampMapping(mappingResult?.mapping?.fields));
      })
      .catch((err) => {
        console.warn('[ResidenceProviderModal] Failed to load staff stamps/pdfs:', err);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingStamps(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, profile?.uid, profile?.role]);

  const handleChangeStampOwner = (nextOwnerUid: string) => {
    if (!canSelectAnyStaffStamp(profile?.role)) return;
    setSelectedStampOwnerUid(nextOwnerUid);
    if (step === 2) {
      void generatePdf(nextOwnerUid);
    }
  };

  const handleSubmit = () => {
    onSave(formData as ResidenceProvider);
    onClose();
  };

  const generatePdf = async (overrideStampOwnerUid?: string) => {
    setIsGenerating(true);
    const effectiveStampOwnerUid = profile && !canSelectAnyStaffStamp(profile.role)
      ? profile.uid
      : (overrideStampOwnerUid !== undefined ? overrideStampOwnerUid : selectedStampOwnerUid);
    try {
      const [sourceResult, mappingResult] = await Promise.all([
        resolveProductionPdfSource("residence_provider", { staffUid: effectiveStampOwnerUid }),
        resolveProductionPdfMapping("residence_provider"),
      ]);

      setPdfSourceType(sourceResult.sourceType);
      setPdfFallbackReason(sourceResult.fallbackReason || null);
      setCoordSourceType(mappingResult.sourceType);
      setCoordVersion(mappingResult.publishedVersion || null);

      if (sourceResult.sourceType === "built_in" && sourceResult.fallbackReason) {
        console.warn(`업로드된 작성용 PDF를 불러오지 못해 기본 서식을 사용했습니다.\n사유: ${sourceResult.fallbackReason}`);
      }

      const pdfDoc = await PDFDocument.load(sourceResult.bytes);
      const customFont = await embedKoreanFont(pdfDoc);

      const pages = pdfDoc.getPages();

      let relText = '';
      if (formData.relationship === 'relative') relText = '친척';
      else if (formData.relationship === 'employer') relText = '고용주';
      else if (formData.relationship === 'other') relText = formData.relationshipOther || '기타';
      
      const pDate = formData.providerDate ? formData.providerDate.split('-') : [];
      const bDate = formData.providerDate ? formData.providerDate.split('-') : [];

      const fieldValues = {
        foreignerName: formData.foreignerName || '',
        foreignerRegistrationNumber: formData.foreignerRegistrationNumber || '',
        name: formData.name || '',
        nationality: formData.nationality || '',
        contact: formData.contact || '',
        registrationNumber: formData.registrationNumber || '',
        
        gender_male: formData.gender === 'male',
        gender_female: formData.gender === 'female',

        relationshipText: relText,

        ownershipType_self: formData.ownershipType === 'self',
        ownershipType_rent: formData.ownershipType === 'rent',
        ownershipType_other: formData.ownershipType === 'other',
        ownershipTypeOtherText: formData.ownershipType === 'other' ? formData.ownershipTypeOther : '',

        housingType_house: formData.housingType === 'house',
        housingType_dormitory: formData.housingType === 'dormitory',
        housingType_lodging: formData.housingType === 'lodging',
        housingType_other: formData.housingType === 'other',
        housingTypeOtherText: formData.housingType === 'other' ? formData.housingTypeOther : '',

        pDate_year: pDate.length === 3 ? pDate[0] : '',
        pDate_month: pDate.length === 3 ? pDate[1] : '',
        pDate_day: pDate.length === 3 ? pDate[2] : '',

        bDate_year: bDate.length === 3 ? bDate[0] : '',
        bDate_month: bDate.length === 3 ? bDate[1] : '',
        bDate_day: bDate.length === 3 ? bDate[2] : '',

        signature_name: formData.name || '',
        confirmation_name: formData.name || ''
      };

      if (mappingResult?.mapping?.fields) {
        const stampRes = await injectAssigneeStampIfAvailable({
          pdfDoc,
          mappingFields: mappingResult.mapping.fields,
          fieldValues,
          ownerUid: effectiveStampOwnerUid,
          preloadedStamps: staffStamps,
        });
        setHasStampField(stampRes.hasStampField);
      }

      const finalFieldValues = sourceResult.isStaffCustomPdf
        ? stripOfficeAndAgentFieldsForStaffPdf("residence_provider", fieldValues)
        : fieldValues;

      renderPdfMappings(pages, mappingResult.mapping.fields, finalFieldValues, customFont);
      
      const pdfBytes = await pdfDoc.save();
      const blob = new Blob([pdfBytes.buffer.slice(pdfBytes.byteOffset, pdfBytes.byteOffset + pdfBytes.byteLength) as ArrayBuffer], { type: 'application/pdf' });
      
      if (pdfUrl) URL.revokeObjectURL(pdfUrl);
      const url = URL.createObjectURL(blob);
      setPdfUrl(url);
      setPdfBlob(blob);
      setStep(2);
    } catch (e) {
      console.error('PDF generation error', e);
      alert('PDF 생성 중 오류가 발생했습니다. (파일이 존재하지 않거나 렌더링에 실패했습니다.)');
    } finally {
      setIsGenerating(false);
    }
  };

  useEffect(() => {
    return () => {
      if (pdfUrl) URL.revokeObjectURL(pdfUrl);
    };
  }, [pdfUrl]);

  const handleDownload = () => {
    if (!pdfUrl) return;
    const a = document.createElement('a');
    a.href = pdfUrl;
    a.download = `거주_숙소제공확인서_${formData.name || '무명'}.pdf`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handlePrint = () => {
    if (!pdfUrl) return;
    openDocumentPreview({
      url: pdfUrl,
      name: `거주_숙소제공확인서_${formData.name || '무명'}.pdf`,
      mimeType: 'application/pdf',
    });
  };

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
        <motion.div 
          initial={{ scale: 0.95, opacity: 0, y: 10 }}
          animate={{ scale: 1, opacity: 1, y: 0 }}
          exit={{ scale: 0.95, opacity: 0, y: 10 }}
          className="bg-neutral-50 dark:bg-neutral-900 w-full max-w-4xl h-[90vh] rounded-2xl shadow-2xl flex flex-col overflow-hidden border border-neutral-200 dark:border-neutral-800"
        >
          {/* Header */}
          <div className="bg-white dark:bg-neutral-900 px-6 py-4 flex items-center justify-between border-b border-neutral-200 dark:border-neutral-800 shrink-0">
            <div className="flex flex-col">
              <h1 className="text-xl sm:text-2xl text-neutral-900 dark:text-white tracking-wider font-semibold">
                거주/숙소제공확인서 
              </h1>
              <p className="text-neutral-500 text-[10px] sm:text-xs tracking-wider mt-0.5">
                {step === 1 ? '1단계: 정보 입력' : '2단계: 미리보기 및 출력'}
              </p>
            </div>
            <button onClick={onClose} className="p-2 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full dark:text-neutral-400"><X size={20} /></button>
          </div>
          
          {/* Body */}
          <div className="flex-1 overflow-hidden flex flex-col relative bg-neutral-100 dark:bg-neutral-950">
            {step === 1 ? (
              <div className="flex-1 overflow-y-auto p-6 flex justify-center custom-scrollbar">
                <div className="w-full max-w-[800px] h-fit mb-8 space-y-6">
                  {profile && (
                    <StaffStampSelectorBanner
                      hasStampField={hasStampField}
                      profile={profile}
                      users={users}
                      stamps={staffStamps}
                      selectedOwnerUid={selectedStampOwnerUid}
                      onChangeOwnerUid={handleChangeStampOwner}
                      defaultAssigneeUid={assignedStaffId}
                      defaultAssigneeName={assignedStaffName}
                      isLoading={isLoadingStamps}
                      staffPdfUids={staffPdfUids}
                      hasCustomPdfForSelected={
                        selectedStampOwnerUid !== STAMP_NONE_VALUE &&
                        staffPdfUids.has(selectedStampOwnerUid)
                      }
                    />
                  )}
                  {/* 거주/숙소를 제공 받는 자(외국인) 카드 */}
                  <div className="bg-white dark:bg-neutral-900 rounded-xl p-8 shadow-sm border border-neutral-200 dark:border-neutral-800 space-y-4">
                    <h2 className="text-lg font-bold text-neutral-800 dark:text-neutral-200 border-b border-neutral-100 dark:border-neutral-800 pb-3 mb-4">
                      거주/숙소를 제공 받는 자(외국인)
                    </h2>
                    <fieldset className="space-y-4">
                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <div className="flex items-center gap-2 mb-2">
                            <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">
                              국적
                            </label>
                            {nationalities.find(n => n.name === (formData.foreignerNationality || ''))?.isTuberculosisRisk && (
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
                            {nationalities.find(n => n.name === (formData.foreignerNationality || ''))?.isHighRisk && (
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
                            {nationalities.find(n => n.name === (formData.foreignerNationality || ''))?.isApostille && (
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
                          <div className={cn("grid gap-2", (!nationalities.some(n => n.name === (formData.foreignerNationality || '')) && formData.foreignerNationality !== '') ? "grid-cols-2" : "grid-cols-1")}>
                            <SearchableSelect
                              options={[
                                ...nationalities.map(n => ({ value: n.name, label: n.englishName ? `${n.name}(${n.englishName})` : n.name })),
                                { value: '기타', label: '기타' }
                              ]}
                              value={(nationalities.some(n => n.name === (formData.foreignerNationality || ''))) ? (formData.foreignerNationality || '') : (formData.foreignerNationality ? '기타' : '')}
                              onChange={(val) => {
                                setFormData({ ...formData, foreignerNationality: val === '기타' ? '기타' : val });
                              }}
                              placeholder="국적 검색 또는 선택"
                            />
                            {(!nationalities.some(n => n.name === (formData.foreignerNationality || '')) && formData.foreignerNationality !== '') && (
                              <input 
                                type="text" 
                                required 
                                className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white" 
                                value={formData.foreignerNationality === '기타' ? '' : (formData.foreignerNationality || '')} 
                                onChange={(e) => setFormData({ ...formData, foreignerNationality: e.target.value })}
                                placeholder="국적 입력"
                              />
                            )}
                          </div>
                        </div>
                        <div className="space-y-2">
                          <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">외국인등록(거소)번호</label>
                          <input 
                            type="text" 
                            className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white" 
                            value={formData.foreignerRegistrationNumber || ''} 
                            onChange={(e) => setFormData({ ...formData, foreignerRegistrationNumber: formatRegistrationNumber(e.target.value) })} 
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">성명</label>
                          <input 
                            type="text" 
                            className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white" 
                            value={formData.foreignerName || ''} 
                            onChange={(e) => setFormData({ ...formData, foreignerName: e.target.value })} 
                          />
                        </div>
                        <div className="space-y-2">
                          <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">연락처</label>
                          <input 
                            type="text" 
                            className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white" 
                            value={formData.foreignerContact || ''} 
                            onChange={(e) => setFormData({ ...formData, foreignerContact: formatPhoneNumber(e.target.value) })} 
                          />
                        </div>
                      </div>

                      <div className="space-y-2">
                        <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">주소</label>
                        <input 
                          type="text" 
                          className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white" 
                          value={formData.foreignerAddress || ''} 
                          onChange={(e) => setFormData({ ...formData, foreignerAddress: e.target.value })} 
                          placeholder="거주지 주소 입력"
                        />
                      </div>
                    </fieldset>
                  </div>

                  {/* 거주/숙소 제공자 카드 */}
                  <div className="bg-white dark:bg-neutral-900 rounded-xl p-8 shadow-sm border border-neutral-200 dark:border-neutral-800 space-y-4">
                    <h2 className="text-lg font-bold text-neutral-800 dark:text-neutral-200 border-b border-neutral-100 dark:border-neutral-800 pb-3 mb-4">
                      거주/숙소 제공자
                    </h2>
                    <fieldset className="space-y-4">
                      <div className="grid grid-cols-2 gap-4">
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
                              placeholder="국적 검색 또는 선택"
                            />
                            {(!nationalities.some(n => n.name === (formData.nationality || '')) && formData.nationality !== '') && (
                              <input 
                                type="text" 
                                required 
                                className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white" 
                                value={formData.nationality === '기타' ? '' : (formData.nationality || '')} 
                                onChange={(e) => setFormData({ ...formData, nationality: e.target.value })}
                                placeholder="국적 입력"
                              />
                            )}
                          </div>
                        </div>
                        <div className="space-y-2">
                          <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">주민/외국인등록번호</label>
                          <input 
                            type="text" 
                            required 
                            className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white" 
                            value={formData.registrationNumber || ''} 
                            onChange={(e) => setFormData({ ...formData, registrationNumber: formatRegistrationNumber(e.target.value) })} 
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">성명</label>
                          <input type="text" required className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white" value={formData.name || ''} onChange={(e) => setFormData({ ...formData, name: e.target.value })} />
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
                          <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">외국인과의 관계</label>
                          <select className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white" value={formData.relationship} onChange={(e) => setFormData({ ...formData, relationship: e.target.value as 'relative' | 'employer' | 'other' })}>
                            <option value="relative">친척</option>
                            <option value="employer">고용주</option>
                            <option value="other">기타</option>
                          </select>
                          {formData.relationship === 'other' && (
                            <input type="text" placeholder="관계 입력" className="w-full mt-2 p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white" value={formData.relationshipOther || ''} onChange={(e) => setFormData({ ...formData, relationshipOther: e.target.value })} />
                          )}
                        </div>
                        <div className="space-y-2">
                          <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">업체명</label>
                          <input 
                            type="text" 
                            placeholder="업체명 (해당 시 입력)"
                            className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white" 
                            value={formData.companyName || ''} 
                            onChange={(e) => setFormData({ ...formData, companyName: e.target.value })} 
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">소유형태</label>
                          <select className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white" value={formData.ownershipType} onChange={(e) => setFormData({ ...formData, ownershipType: e.target.value as 'self' | 'rent' | 'other' })}>
                            <option value="self">자가소유</option>
                            <option value="rent">임대</option>
                            <option value="other">기타</option>
                          </select>
                          {formData.ownershipType === 'other' && (
                            <input type="text" placeholder="소유형태 입력" className="w-full mt-2 p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white" value={formData.ownershipTypeOther || ''} onChange={(e) => setFormData({ ...formData, ownershipTypeOther: e.target.value })} />
                          )}
                        </div>
                        <div className="space-y-2">
                          <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">주거형태</label>
                          <select className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white" value={formData.housingType} onChange={(e) => setFormData({ ...formData, housingType: e.target.value as 'house' | 'dormitory' | 'lodging' | 'other' })}>
                            <option value="house">개인주택 등</option>
                            <option value="dormitory">기숙사</option>
                            <option value="lodging">고시원 등 단기숙박시설</option>
                            <option value="other">기타</option>
                          </select>
                          {formData.housingType === 'other' && (
                            <input type="text" placeholder="주거형태 입력" className="w-full mt-2 p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white" value={formData.housingTypeOther || ''} onChange={(e) => setFormData({ ...formData, housingTypeOther: e.target.value })} />
                          )}
                        </div>
                      </div>

                      <div className="space-y-2">
                        <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">거주/숙소제공일(작성일)</label>
                        <DatePicker
                          selected={parseDate(formData.providerDate)}
                          onChange={(date) => setFormData({ ...formData, providerDate: date ? format(date, 'yyyy-MM-dd') : '' })}
                          dateFormat="yyyy-MM-dd"
                          locale="ko"
                          placeholderText="날짜 선택"
                          showYearDropdown
                          showMonthDropdown
                          dropdownMode="select"
                          yearDropdownItemNumber={100}
                          scrollableYearDropdown
                          className="w-full p-3 bg-neutral-50 dark:bg-neutral-800 border-none rounded-xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white"
                        />
                      </div>
                    </fieldset>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex-1 overflow-x-auto overflow-y-auto flex flex-col w-full h-full bg-neutral-200 custom-scrollbar relative">
                {pdfSourceType && (
                  <div className="w-full max-w-[600px] mx-auto mt-4 px-4 shrink-0 grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {/* Base PDF Source Indicator */}
                    <div className={`flex flex-col p-3 rounded-xl border text-xs gap-1 ${
                      pdfSourceType === "writable_pdf" 
                        ? "bg-green-50 dark:bg-green-950/20 border-green-200 dark:border-green-900/50 text-green-700 dark:text-green-300"
                        : "bg-amber-50 dark:bg-amber-950/20 border-amber-200 dark:border-amber-900/50 text-amber-700 dark:text-amber-300"
                    }`}>
                      <div className="flex items-center gap-1.5 font-bold">
                        <span className="w-1.5 h-1.5 rounded-full bg-current" />
                        원본 서식: {pdfSourceType === "writable_pdf" ? "작성용 PDF" : "기본 서식"}
                      </div>
                      {pdfSourceType === "built_in" && pdfFallbackReason && (
                        <span className="text-[10px] opacity-80 pl-3">사유: {pdfFallbackReason}</span>
                      )}
                    </div>

                    {/* Coordinate Source Indicator */}
                    <div className={`flex flex-col p-3 rounded-xl border text-xs gap-1 ${
                      coordSourceType === "published"
                        ? "bg-indigo-50 dark:bg-indigo-950/20 border-indigo-200 dark:border-indigo-900/50 text-indigo-700 dark:text-indigo-300"
                        : "bg-neutral-50 dark:bg-neutral-800/50 border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300"
                    }`}>
                      <div className="flex items-center gap-1.5 font-bold">
                        <span className="w-1.5 h-1.5 rounded-full bg-current" />
                        인쇄 좌표: {coordSourceType === "published" ? `관리자 적용 좌표 v${coordVersion}` : "기본 좌표"}
                      </div>
                    </div>
                  </div>
                )}
                {profile && (
                  <div className="w-full max-w-[600px] mx-auto mt-3 px-4 shrink-0">
                    <StaffStampSelectorBanner
                      hasStampField={hasStampField}
                      profile={profile}
                      users={users}
                      stamps={staffStamps}
                      selectedOwnerUid={selectedStampOwnerUid}
                      onChangeOwnerUid={handleChangeStampOwner}
                      defaultAssigneeUid={assignedStaffId}
                      defaultAssigneeName={assignedStaffName}
                      isLoading={isLoadingStamps}
                      staffPdfUids={staffPdfUids}
                      hasCustomPdfForSelected={
                        selectedStampOwnerUid !== STAMP_NONE_VALUE &&
                        staffPdfUids.has(selectedStampOwnerUid)
                      }
                    />
                  </div>
                )}
                {pdfBlob ? (
                  <div className="p-8 m-auto shrink-0">
                    <Document
                      file={pdfBlob}
                      loading={<div className="text-neutral-500 my-10">PDF 렌더링 중...</div>}
                    >
                      <Page pageNumber={1} renderTextLayer={false} renderAnnotationLayer={false} className="shadow-2xl mb-4" width={600} />
                    </Document>
                  </div>
                ) : (
                  <div className="flex items-center justify-center w-full h-full text-neutral-500 font-medium">
                    PDF 렌더링 중...
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Footer Actions */}
          <div className="bg-white dark:bg-neutral-900 border-t border-neutral-200 dark:border-neutral-800 px-6 py-4 shrink-0 flex justify-between items-center">
            {step === 1 ? (
              <div className="w-full flex justify-between">
                <div></div>
                
                <button 
                  onClick={() => generatePdf()}
                  disabled={isGenerating}
                  className="bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white px-8 py-2.5 rounded-lg font-bold text-[0.85rem] tracking-wide transition-colors flex items-center justify-center gap-2 shadow-sm"
                >
                  {isGenerating ? 'PDF 렌더링 중...' : '미리보기'}
                </button>
              </div>
            ) : (
              <div className="w-full flex justify-between items-center">
                <button 
                  onClick={() => setStep(1)}
                  className="border border-neutral-300 dark:border-neutral-600 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-700 dark:text-neutral-300 px-6 py-2.5 rounded-lg font-bold text-[0.85rem] tracking-wide transition-colors flex items-center justify-center gap-2 shadow-sm"
                >
                  <ChevronLeft size={18} /> 다시 입력하기
                </button>
                <div className="flex gap-3">
                  <button 
                    onClick={handlePrint}
                    className="bg-blue-600 hover:bg-blue-700 text-white px-6 py-2.5 rounded-lg font-bold text-[0.85rem] tracking-wide transition-colors flex items-center justify-center gap-2 shadow-sm"
                  >
                    열기
                  </button>
                  <button 
                    onClick={handleDownload}
                    className="bg-neutral-800 hover:bg-neutral-900 dark:bg-neutral-700 dark:hover:bg-neutral-600 text-white p-2.5 rounded-lg font-bold transition-colors flex items-center justify-center shadow-sm"
                    title="PDF 다운로드"
                  >
                    <Download size={20} />
                  </button>
                </div>
              </div>
            )}
          </div>
        </motion.div>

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

      </div>
    </AnimatePresence>
  );
}
